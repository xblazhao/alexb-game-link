import { randomBytes } from "node:crypto";

// Persistent player-to-player features. Room chat remains isolated in chat.mjs.
export function createSocial({ db, one, all, run, fail, limit, isOnline = () => false }) {
  if (one("pragma user_version").user_version === 10) {
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE friendships(
        user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created INTEGER NOT NULL,
        PRIMARY KEY(user_a,user_b), CHECK(user_a<user_b)
      );
      CREATE TABLE friend_requests(
        from_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        to_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        note TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL,
        PRIMARY KEY(from_user,to_user), CHECK(from_user<>to_user)
      );
      CREATE TABLE user_blocks(
        owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created INTEGER NOT NULL,
        PRIMARY KEY(owner,blocked), CHECK(owner<>blocked)
      );
      CREATE TABLE social_preferences(
        user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        request_policy TEXT NOT NULL DEFAULT 'anyone' CHECK(request_policy IN ('anyone','teammates','closed')),
        presence_visibility TEXT NOT NULL DEFAULT 'friends' CHECK(presence_visibility IN ('anyone','friends','hidden')),
        updated INTEGER NOT NULL
      );
      INSERT INTO social_preferences(user,updated) SELECT id,unixepoch()*1000 FROM users;
      CREATE TABLE direct_conversations(
        user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created INTEGER NOT NULL,updated INTEGER NOT NULL,
        PRIMARY KEY(user_a,user_b), CHECK(user_a<user_b)
      );
      CREATE TABLE recent_teammates(
        user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        teammate INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seen INTEGER NOT NULL,game TEXT NOT NULL,
        PRIMARY KEY(user,teammate), CHECK(user<>teammate)
      );
      CREATE TABLE social_groups(
        id TEXT PRIMARY KEY,name TEXT NOT NULL,
        owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created INTEGER NOT NULL
      );
      CREATE TABLE social_group_members(
        group_id TEXT NOT NULL REFERENCES social_groups(id) ON DELETE CASCADE,
        user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        joined INTEGER NOT NULL,PRIMARY KEY(group_id,user)
      );
      CREATE TABLE social_messages(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('text','room_invite')),
        sender INTEGER REFERENCES users(id) ON DELETE SET NULL,
        sender_name TEXT NOT NULL,nonce TEXT NOT NULL,text TEXT NOT NULL,
        mime TEXT,image BLOB,room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
        room_code TEXT,created INTEGER NOT NULL,
        UNIQUE(conversation,sender,nonce)
      );
      CREATE TABLE social_reads(
        user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        conversation TEXT NOT NULL,message_id INTEGER NOT NULL,updated INTEGER NOT NULL,
        PRIMARY KEY(user,conversation)
      );
      CREATE INDEX friend_requests_inbox ON friend_requests(to_user,created DESC);
      CREATE INDEX recent_teammates_user ON recent_teammates(user,seen DESC);
      CREATE INDEX social_messages_conversation ON social_messages(conversation,id);
      CREATE INDEX social_group_members_user ON social_group_members(user,group_id);
      PRAGMA user_version=11; COMMIT;`);
  }

  const mutations = new Set([
    "request", "respond", "remove", "block", "unblock",
    "groupCreate", "groupAdd", "groupRename", "groupClose", "groupLeave",
    "send", "invite", "messages", "preferences",
  ]);
  const pair = (a, b) => [Math.min(a, b), Math.max(a, b)];
  const directId = (a, b) => `d:${Math.min(a, b)}:${Math.max(a, b)}`;
  const groupId = (id) => `g:${id}`;
  const preferences = (user) => one("select request_policy as requestPolicy,presence_visibility as presenceVisibility from social_preferences where user=?", user)
    || { requestPolicy: "anyone", presenceVisibility: "friends" };
  const blocked = (a, b) => !!one(
    "select 1 from user_blocks where (owner=? and blocked=?) or (owner=? and blocked=?)",
    a, b, b, a,
  );
  const isFriend = (a, b) => !!one(
    "select 1 from friendships where user_a=? and user_b=?",
    ...pair(a, b),
  );
  function onlineFor(viewer, target) {
    const visibility = preferences(target).presenceVisibility;
    return !!isOnline(target) && (visibility === "anyone" || (visibility === "friends" && isFriend(viewer, target)));
  }
  function userId(value) {
    if (!Number.isSafeInteger(value) || value < 1) fail("请选择有效玩家");
    return value;
  }
  function dmAccess(conversation, user, allowHistory = true) {
    const match = /^d:([1-9]\d*):([1-9]\d*)$/.exec(conversation || "");
    if (!match) fail("会话不存在", 404);
    const a = Number(match[1]), b = Number(match[2]);
    if (a >= b || ![a, b].includes(user)) fail("无权查看此会话", 403);
    if (!one("select 1 from users where id=? and disabled=0", a)
      || !one("select 1 from users where id=? and disabled=0", b)) fail("这段私聊暂不可用", 403);
    if (blocked(a, b)) fail("该私聊当前不可用", 403);
    const direct = one("select 1 from direct_conversations where user_a=? and user_b=?", a, b);
    const friend = isFriend(a, b);
    if (!friend && !(allowHistory && direct)) fail("请先互相添加好友", 403);
    return { a, b, canSend: friend, conversation };
  }
  function groupAccess(conversation, user) {
    const match = /^g:([a-zA-Z0-9_-]{8,40})$/.exec(conversation || "");
    if (!match) fail("群组不存在", 404);
    const id = match[1];
    const group = one("select id,name,owner,created from social_groups where id=?", id);
    if (!group || !one("select 1 from social_group_members where group_id=? and user=?", id, user))
      fail("你已不在这个群组中", 403);
    return { group, conversation };
  }
  function access(conversation, user, allowHistory = true) {
    if (typeof conversation !== "string" || conversation.length > 48) fail("会话无效");
    return conversation.startsWith("d:")
      ? { type: "direct", ...dmAccess(conversation, user, allowHistory) }
      : { type: "group", ...groupAccess(conversation, user) };
  }
  function createDirect(a, b, now = Date.now()) {
    const [user_a, user_b] = pair(a, b);
    run("insert into direct_conversations(user_a,user_b,created,updated) values(?,?,?,?) on conflict(user_a,user_b) do nothing", user_a, user_b, now, now);
  }
  function establishFriend(a, b, now = Date.now()) {
    if (a === b) fail("不能添加自己");
    const [user_a, user_b] = pair(a, b);
    run("insert into friendships(user_a,user_b,created) values(?,?,?) on conflict(user_a,user_b) do nothing", user_a, user_b, now);
    run("delete from friend_requests where (from_user=? and to_user=?) or (from_user=? and to_user=?)", a, b, b, a);
    createDirect(a, b, now);
  }
  function statusFor(user, other) {
    if (blocked(user, other)) return "blocked";
    if (isFriend(user, other)) return "friend";
    if (one("select 1 from friend_requests where from_user=? and to_user=?", other, user)) return "incoming";
    if (one("select 1 from friend_requests where from_user=? and to_user=?", user, other)) return "outgoing";
    return "none";
  }
  function search(user, raw) {
    limit("socialSearch" + user, 120);
    if (typeof raw !== "string") fail("请输入玩家昵称或账号");
    const query = raw.trim();
    if (query.length < 2 || query.length > 32) fail("请输入至少 2 个字符");
    const escaped = query.replace(/[\\%_]/g, "\\$&");
    return all(`select id,name,nick from users
      where disabled=0 and id<>? and (name like ? escape '\\' or nick like ? escape '\\')
      order by case when lower(name)=lower(?) then 0 else 1 end,nick collate nocase limit 30`,
    user, escaped + "%", "%" + escaped + "%", query)
      .filter((item) => !blocked(user, item.id))
      .map((item) => ({ ...item, status: statusFor(user, item.id), online: onlineFor(user, item.id) }));
  }
  function currentFriends(user) {
    return all(`select u.id,u.name,u.nick,f.created
      from friendships f join users u on u.id=case when f.user_a=? then f.user_b else f.user_a end
      where (f.user_a=? or f.user_b=?) and u.disabled=0 order by u.nick collate nocase`, user, user, user)
      .map((item) => ({ ...item, online: onlineFor(user, item.id), conversation: directId(user, item.id) }));
  }
  function latest(conversation) {
    const item = one(`select m.id,m.kind,m.text,m.sender_name,m.created,m.image is not null as image
      from social_messages m where m.conversation=? order by m.id desc limit 1`, conversation);
    if (!item) return null;
    return { id: item.id, kind: item.kind, text: item.kind === "room_invite" ? "邀请你加入一场联机" : item.text,
      sender: item.sender_name, image: !!item.image, created: item.created };
  }
  function unread(user, conversation) {
    const read = one("select message_id from social_reads where user=? and conversation=?", user, conversation)?.message_id || 0;
    return one("select count(*) as n from social_messages where conversation=? and id>? and (sender is null or sender<>?)", conversation, read, user).n;
  }
  function state(user) {
    const friends = currentFriends(user);
    const incoming = all(`select r.from_user as id,u.name,u.nick,r.note,r.created
      from friend_requests r join users u on u.id=r.from_user
      where r.to_user=? and u.disabled=0 order by r.created desc limit 50`, user)
      .filter((item) => !blocked(user, item.id)).map((item) => ({ ...item, online: onlineFor(user, item.id) }));
    const outgoing = all(`select r.to_user as id,u.name,u.nick,r.note,r.created
      from friend_requests r join users u on u.id=r.to_user
      where r.from_user=? and u.disabled=0 order by r.created desc limit 50`, user)
      .filter((item) => !blocked(user, item.id));
    const blockedUsers = all(`select u.id,u.name,u.nick,b.created
      from user_blocks b join users u on u.id=b.blocked
      where b.owner=? and u.disabled=0 order by b.created desc`, user);
    const recent = all(`select t.teammate as id,u.name,u.nick,t.game,t.seen
      from recent_teammates t join users u on u.id=t.teammate
      where t.user=? and u.disabled=0 order by t.seen desc limit 24`, user)
      .map((item) => ({ ...item, online: onlineFor(user, item.id), status: statusFor(user, item.id) }));
    const conversations = [];
    const directRows = all(`select d.user_a,d.user_b,d.updated,u.id as peer_id,u.name,u.nick
      from direct_conversations d join users u on u.id=case when d.user_a=? then d.user_b else d.user_a end
      where (d.user_a=? or d.user_b=?) and u.disabled=0`, user, user, user);
    for (const d of directRows) {
      if (blocked(user, d.peer_id)) continue;
      const id = directId(user, d.peer_id), last = latest(id);
      if (!last && !isFriend(user, d.peer_id)) continue;
      conversations.push({ id, type: "direct", title: d.nick, peer: d.peer_id,
        online: onlineFor(user, d.peer_id), friend: isFriend(user, d.peer_id),
        updated: last?.created || d.updated, latest: last, unread: unread(user, id) });
    }
    const groups = all(`select g.id,g.name,g.owner,g.created,count(m.user) as members
      from social_groups g join social_group_members mine on mine.group_id=g.id and mine.user=?
      join social_group_members m on m.group_id=g.id group by g.id order by g.created desc`, user);
    const groupItems = groups.map((g) => {
      const id = groupId(g.id), last = latest(id);
      return { id: g.id, conversation: id, name: g.name, owner: g.owner,
        members: g.members, created: g.created, updated: last?.created || g.created,
        latest: last, unread: unread(user, id) };
    });
    for (const g of groupItems) conversations.push({ id: g.conversation, type: "group", title: g.name,
      updated: g.updated, latest: g.latest, unread: g.unread, members: g.members });
    conversations.sort((a, b) => b.updated - a.updated);
    return { friends, incoming, outgoing, blocked: blockedUsers, recent, groups: groupItems, conversations, preferences: preferences(user),
      totals: { friends: friends.length, requests: incoming.length, unread: conversations.reduce((sum, c) => sum + c.unread, 0) } };
  }
  function addRequest(user, body) {
    limit("socialRequest" + user, 12);
    const target = userId(body.user);
    if (target === user) fail("不能添加自己");
    const person = one("select id from users where id=? and disabled=0", target);
    if (!person) fail("这个账号当前不可用");
    if (blocked(user, target)) fail("你与该玩家的隐私设置不允许此操作", 403);
    if (isFriend(user, target)) fail("你们已经是好友");
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 80) : "";
    if (one("select 1 from friend_requests where from_user=? and to_user=?", target, user)) {
      establishFriend(user, target);
      return { accepted: true, state: state(user) };
    }
    const policy = preferences(target).requestPolicy;
    if (policy === "closed") fail("对方暂不接收新的好友申请", 403);
    if (policy === "teammates" && !one(`select 1 from recent_teammates where
      ((user=? and teammate=?) or (user=? and teammate=?)) and seen>?`,
    user, target, target, user, Date.now() - 30 * 86400000)) fail("对方只接收最近队友的好友申请", 403);
    run("insert into friend_requests(from_user,to_user,note,created) values(?,?,?,?) on conflict(from_user,to_user) do update set note=excluded.note,created=excluded.created", user, target, note, Date.now());
    return { accepted: false, state: state(user) };
  }
  function respond(user, body) {
    const target = userId(body.user);
    if (body.accept === true) {
      if (!run("delete from friend_requests where from_user=? and to_user=?", target, user).changes)
        fail("好友申请已处理");
      if (blocked(user, target)) fail("请先解除屏蔽");
      establishFriend(user, target);
    } else {
      run("delete from friend_requests where from_user=? and to_user=?", target, user);
      run("delete from friend_requests where from_user=? and to_user=?", user, target);
    }
    return state(user);
  }
  function removeFriend(user, body) {
    const target = userId(body.user);
    if (!run("delete from friendships where user_a=? and user_b=?", ...pair(user, target)).changes)
      fail("好友关系已变更，请刷新");
    return state(user);
  }
  function block(user, body) {
    const target = userId(body.user);
    if (target === user) fail("不能屏蔽自己");
    if (!one("select id from users where id=?", target)) fail("账号不存在");
    run("insert into user_blocks(owner,blocked,created) values(?,?,?) on conflict(owner,blocked) do nothing", user, target, Date.now());
    run("delete from friendships where user_a=? and user_b=?", ...pair(user, target));
    run("delete from friend_requests where (from_user=? and to_user=?) or (from_user=? and to_user=?)", user, target, target, user);
    return state(user);
  }
  function unblock(user, body) {
    const target = userId(body.user);
    run("delete from user_blocks where owner=? and blocked=?", user, target);
    return state(user);
  }
  function updatePreferences(user, body) {
    const { requestPolicy, presenceVisibility } = body;
    if (!["anyone","teammates","closed"].includes(requestPolicy)
      || !["anyone","friends","hidden"].includes(presenceVisibility)) fail("隐私设置无效");
    run(`insert into social_preferences(user,request_policy,presence_visibility,updated) values(?,?,?,?)
      on conflict(user) do update set request_policy=excluded.request_policy,
      presence_visibility=excluded.presence_visibility,updated=excluded.updated`,
    user, requestPolicy, presenceVisibility, Date.now());
    return state(user);
  }
  function createGroup(user, body) {
    limit("socialGroupCreate" + user, 8);
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 32)
      fail("群名称请填写 1 至 32 个字符");
    const ids = [...new Set(Array.isArray(body.users) ? body.users.map(userId) : [])].filter((id) => id !== user);
    if (ids.length < 1) fail("请至少选择一位好友");
    if (ids.length > 31) fail("一个群组最多 32 人");
    for (const id of ids) if (!one("select 1 from users where id=? and disabled=0", id)
      || !isFriend(user, id) || blocked(user, id)) fail("群组成员只能从好友中选择");
    const id = randomId();
    const now = Date.now();
    run("insert into social_groups(id,name,owner,created) values(?,?,?,?)", id, body.name.trim(), user, now);
    run("insert into social_group_members(group_id,user,joined) values(?,?,?)", id, user, now);
    for (const member of ids) run("insert into social_group_members(group_id,user,joined) values(?,?,?)", id, member, now);
    return state(user);
  }
  function addGroup(user, body) {
    limit("socialGroupInvite" + user, 20);
    const id = typeof body.group === "string" ? body.group : "";
    const g = one("select id from social_groups where id=?", id);
    if (!g || !one("select 1 from social_group_members where group_id=? and user=?", id, user)) fail("群组不存在或你已离开");
    const target = userId(body.user);
    if (!one("select 1 from users where id=? and disabled=0", target)
      || !isFriend(user, target) || blocked(user, target)) fail("只能邀请你的好友");
    if (one("select 1 from social_group_members where group_id=? and user=?", id, target)) return state(user);
    if (one("select count(*) as n from social_group_members where group_id=?", id).n >= 32) fail("群组已满，最多 32 人");
    run("insert into social_group_members(group_id,user,joined) values(?,?,?)", id, target, Date.now());
    const conversation = groupId(id);
    const nonce = randomId();
    run("insert into social_messages(conversation,kind,sender,sender_name,nonce,text,created) values(?,'text',?,?,? ,?,?)",
      conversation, user, one("select nick from users where id=?", user).nick, nonce,
      `邀请 ${one("select nick from users where id=?", target).nick} 加入了群组。`, Date.now());
    return state(user);
  }
  function renameGroup(user, body) {
    const id = typeof body.group === "string" ? body.group : "";
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 32) fail("群名称请填写 1 至 32 个字符");
    const g = one("select owner from social_groups where id=?", id);
    if (!g) fail("群组不存在");
    if (g.owner !== user) fail("只有群主可以修改群名称", 403);
    run("update social_groups set name=? where id=?", body.name.trim(), id);
    return state(user);
  }
  function closeGroup(user, body) {
    const id = typeof body.group === "string" ? body.group : "";
    const g = one("select owner from social_groups where id=?", id);
    if (!g) fail("群组不存在");
    if (g.owner !== user) fail("只有群主可以解散群组", 403);
    deleteGroupData(id);
    run("delete from social_groups where id=?", id);
    return state(user);
  }
  function deleteGroupData(id) {
    const conversation = groupId(id);
    run("delete from social_reads where conversation=?", conversation);
    run("delete from social_messages where conversation=?", conversation);
  }
  function leaveGroup(user, body) {
    const id = typeof body.group === "string" ? body.group : "";
    const g = one("select owner from social_groups where id=?", id);
    if (!g || !run("delete from social_group_members where group_id=? and user=?", id, user).changes) fail("你已不在这个群组中");
    if (g.owner === user) {
      const next = one("select user from social_group_members where group_id=? order by joined,user limit 1", id);
      if (next) run("update social_groups set owner=? where id=?", next.user, id);
      else {
        deleteGroupData(id);
        run("delete from social_groups where id=?", id);
      }
    }
    return state(user);
  }
  function validateMessage(body) {
    if (typeof body.nonce !== "string" || !/^[a-f0-9-]{32,36}$/i.test(body.nonce)) fail("消息标识无效");
    if (body.text !== undefined && typeof body.text !== "string") fail("消息格式无效");
    const text = (body.text ?? "").trim();
    if (text.length > 2000) fail("每条消息最多 2000 字");
    let bytes = null;
    if (body.image !== undefined) {
      if (body.mime !== "image/jpeg" || typeof body.image !== "string" || body.image.length > 699052 || body.image.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(body.image)) fail("图片格式无效");
      bytes = Buffer.from(body.image, "base64");
      if (bytes.toString("base64") !== body.image || bytes.length < 4 || bytes.length > 524288 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) fail("请发送有效的 JPEG 图片");
    }
    if (!text && !bytes) fail("请输入消息或选择图片");
    return { text, bytes };
  }
  const messageColumns = `m.id,m.conversation,m.kind,m.sender as user,m.sender_name as nick,
    m.text,m.image is not null as image,m.created,m.room_id as roomId,m.room_code as roomCode,
    case when m.kind='room_invite' and r.id is not null then 1 else 0 end as roomActive,
    case when r.password_hash is not null then 1 else 0 end as locked`;
  function messages(user, body) {
    const conv = access(body.conversation, user, true);
    if (body.after !== undefined && body.before !== undefined) fail("消息游标无效");
    const cursor = body.after ?? body.before ?? 0;
    if (!Number.isSafeInteger(cursor) || cursor < 0) fail("消息游标无效");
    const forward = body.after !== undefined;
    const size = forward ? 100 : 50;
    const where = forward ? "and m.id>?" : body.before !== undefined ? "and m.id<?" : "";
    const args = where ? [conv.conversation, cursor] : [conv.conversation];
    const items = all(`select ${messageColumns} from social_messages m
      left join rooms r on r.id=m.room_id where m.conversation=? ${where}
      order by m.id ${forward ? "asc" : "desc"} limit ?`, ...args, size + 1);
    const hasMore = items.length > size;
    items.splice(size);
    if (!forward) items.reverse();
    if (body.markRead !== false) {
      const maxId = items.at(-1)?.id || one("select coalesce(max(id),0) as id from social_messages where conversation=?", conv.conversation).id;
      run("insert into social_reads(user,conversation,message_id,updated) values(?,?,?,?) on conflict(user,conversation) do update set message_id=max(social_reads.message_id,excluded.message_id),updated=excluded.updated", user, conv.conversation, maxId, Date.now());
    }
    return { messages: items.map((m) => ({ ...m, image: !!m.image, roomActive: !!m.roomActive, locked: !!m.locked })), hasMore,
      canSend: conv.type === "group" || conv.canSend };
  }
  function send(user, body) {
    const conv = access(body.conversation, user, false);
    if (conv.type === "direct" && !conv.canSend) fail("你们已不是好友，请重新添加后再发送消息", 403);
    const duplicate = one(`select ${messageColumns} from social_messages m left join rooms r on r.id=m.room_id
      where m.conversation=? and m.sender=? and m.nonce=?`, conv.conversation, user, body.nonce);
    if (duplicate) return { ...duplicate, image: !!duplicate.image, roomActive: !!duplicate.roomActive, locked: !!duplicate.locked };
    const { text, bytes } = validateMessage(body);
    limit("social" + user, 50);
    if (bytes) limit("socialImage" + user, 10);
    const totals = one("select count(*) as n,coalesce(sum(length(image)),0) as bytes from social_messages where conversation=?", conv.conversation);
    if (totals.n >= 10000 || totals.bytes + (bytes?.length || 0) > 52428800) fail("这段聊天记录已满");
    const nick = one("select nick from users where id=?", user).nick;
    const result = run(`insert into social_messages(conversation,kind,sender,sender_name,nonce,text,mime,image,created)
      values(?,'text',?,?,?,?,?,?,?)`, conv.conversation, user, nick, body.nonce, text, bytes ? "image/jpeg" : null, bytes, Date.now());
    if (conv.type === "direct") run("update direct_conversations set updated=? where user_a=? and user_b=?", Date.now(), ...pair(user, conv.b === user ? conv.a : conv.b));
    const message = one(`select ${messageColumns} from social_messages m left join rooms r on r.id=m.room_id where m.id=?`, result.lastInsertRowid);
    return { ...message, image: !!message.image, roomActive: !!message.roomActive, locked: !!message.locked };
  }
  function invite(user, body) {
    limit("socialRoomInvite" + user, 40);
    const conv = access(body.conversation, user, false);
    if (conv.type === "direct" && !conv.canSend) fail("请先互相添加好友", 403);
    const id = typeof body.roomId === "string" ? body.roomId : "";
    const room = one("select r.id,r.code,r.title,r.game,r.started,r.expires,r.password_hash from rooms r join members m on m.room=r.id where r.id=? and m.user=?", id, user);
    if (!room) fail("请先进入一个有效房间");
    const nonce = typeof body.nonce === "string" && /^[a-f0-9-]{32,36}$/i.test(body.nonce) ? body.nonce : randomId();
    const nick = one("select nick from users where id=?", user).nick;
    const result = run(`insert into social_messages(conversation,kind,sender,sender_name,nonce,text,room_id,room_code,created)
      values(?,'room_invite',?,?,?,'',?,?,?)`, conv.conversation, user, nick, nonce, room.id, room.code, Date.now());
    if (conv.type === "direct") run("update direct_conversations set updated=? where user_a=? and user_b=?", Date.now(), ...pair(user, conv.b === user ? conv.a : conv.b));
    const message = one(`select ${messageColumns} from social_messages m left join rooms r on r.id=m.room_id where m.id=?`, result.lastInsertRowid);
    return { ...message, image: false, roomActive: true, locked: !!room.password_hash,
      roomTitle: room.title, game: room.game, started: !!room.started, expires: room.expires };
  }
  function image(id, user) {
    if (!Number.isSafeInteger(id) || id < 1) fail("图片不存在", 404);
    const message = one("select conversation,mime,image from social_messages where id=?", id);
    if (!message?.image) fail("图片不存在", 404);
    access(message.conversation, user, true);
    return message;
  }
  function recordPeers(room, user, game) {
    const now = Date.now();
    const peers = all("select user from members where room=? and user<>?", room, user);
    for (const { user: peer } of peers) {
      run("insert into recent_teammates(user,teammate,seen,game) values(?,?,?,?) on conflict(user,teammate) do update set seen=excluded.seen,game=excluded.game", user, peer, now, game);
      run("insert into recent_teammates(user,teammate,seen,game) values(?,?,?,?) on conflict(user,teammate) do update set seen=excluded.seen,game=excluded.game", peer, user, now, game);
    }
  }
  function removeUser(user, hard = false) {
    const groups = all("select g.id,g.owner from social_groups g join social_group_members m on m.group_id=g.id where m.user=?", user);
    for (const group of groups) {
      run("delete from social_group_members where group_id=? and user=?", group.id, user);
      if (group.owner !== user) continue;
      const next = one(`select m.user from social_group_members m join users u on u.id=m.user
        where m.group_id=? and u.disabled=0 order by m.joined,m.user limit 1`, group.id);
      if (next) run("update social_groups set owner=? where id=?", next.user, group.id);
      else {
        deleteGroupData(group.id);
        run("delete from social_groups where id=?", group.id);
      }
    }
    if (hard) {
      const directs = all("select user_a,user_b from direct_conversations where user_a=? or user_b=?", user, user);
      for (const item of directs) deleteConversationData(directId(item.user_a, item.user_b));
    }
  }
  function deleteConversationData(conversation) {
    run("delete from social_reads where conversation=?", conversation);
    run("delete from social_messages where conversation=?", conversation);
  }
  function unreadCount(user) {
    const directs = all("select user_a,user_b from direct_conversations where user_a=? or user_b=?", user, user);
    const groups = all("select group_id from social_group_members where user=?", user);
    let count = 0;
    for (const d of directs) {
      const peer = d.user_a === user ? d.user_b : d.user_a;
      if (!blocked(user, peer)) count += unread(user, directId(user, peer));
    }
    for (const g of groups) count += unread(user, groupId(g.group_id));
    return count;
  }
  function handle(body, user) {
    const op = body?.op;
    switch (op) {
      case "state": return state(user);
      case "search": return search(user, body.query);
      case "request": return addRequest(user, body);
      case "respond": return respond(user, body);
      case "remove": return removeFriend(user, body);
      case "block": return block(user, body);
      case "unblock": return unblock(user, body);
      case "preferences": return updatePreferences(user, body);
      case "groupCreate": return createGroup(user, body);
      case "groupAdd": return addGroup(user, body);
      case "groupRename": return renameGroup(user, body);
      case "groupClose": return closeGroup(user, body);
      case "groupLeave": return leaveGroup(user, body);
      case "messages": return messages(user, body);
      case "send": return send(user, body);
      case "invite": return invite(user, body);
      default: fail("社交操作不存在", 404);
    }
  }
  return { handle, image, recordPeers, removeUser, unreadCount, mutates: (op) => mutations.has(op) };
}

function randomId() {
  return randomBytes(12).toString("hex");
}
