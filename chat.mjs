// Messages and image bytes share the room's SQLite lifecycle and backups.
export function createChat({ db, one, all, run, fail, limit }) {
  if (one("pragma user_version").user_version === 9) {
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE room_messages(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        user INTEGER REFERENCES users(id) ON DELETE SET NULL,
        nick TEXT NOT NULL,nonce TEXT NOT NULL,text TEXT NOT NULL,
        mime TEXT,image BLOB,created INTEGER NOT NULL,
        UNIQUE(room,user,nonce)
      );
      CREATE INDEX room_messages_room_id ON room_messages(room,id);
      PRAGMA user_version=10; COMMIT;`);
  }
  const columns = "id,user,nick,text,image IS NOT NULL AS image,created";
  function member(room, user) {
    if (
      typeof room !== "string" ||
      !one("select 1 from members where room=? and user=?", room, user)
    )
      fail("请先加入该房间", 403);
  }
  function list(body, user) {
    member(body.id, user);
    if (body.after !== undefined && body.before !== undefined)
      fail("消息游标无效");
    const cursor = body.after ?? body.before ?? 0;
    if (!Number.isSafeInteger(cursor) || cursor < 0) fail("消息游标无效");
    const forward = body.after !== undefined;
    const size = forward ? 100 : 50;
    const where = forward
      ? "and id>?"
      : body.before !== undefined
        ? "and id<?"
        : "";
    const args = where ? [body.id, cursor] : [body.id];
    const messages = all(
      `select ${columns} from room_messages where room=? ${where} order by id ${forward ? "asc" : "desc"} limit ?`,
      ...args,
      size + 1,
    );
    const hasMore = messages.length > size;
    messages.splice(size);
    if (!forward) messages.reverse();
    return { messages, hasMore };
  }
  function send(body, user) {
    member(body.id, user.id);
    if (
      typeof body.nonce !== "string" ||
      !/^[a-f0-9-]{32,36}$/i.test(body.nonce)
    )
      fail("消息标识无效");
    const existing = one(
      `select ${columns} from room_messages where room=? and user=? and nonce=?`,
      body.id,
      user.id,
      body.nonce,
    );
    if (existing) return existing;
    if (body.text !== undefined && typeof body.text !== "string")
      fail("消息格式无效");
    const text = (body.text ?? "").trim();
    if (text.length > 2000) fail("每条消息最多 2000 字");
    let bytes = null;
    if (body.image !== undefined) {
      if (
        body.mime !== "image/jpeg" ||
        typeof body.image !== "string" ||
        body.image.length > 699052 ||
        body.image.length % 4 !== 0 ||
        /[^A-Za-z0-9+/=]/.test(body.image)
      )
        fail("图片格式无效");
      bytes = Buffer.from(body.image, "base64");
      if (
        bytes.toString("base64") !== body.image ||
        bytes.length < 4 ||
        bytes.length > 524288 ||
        bytes[0] !== 255 ||
        bytes[1] !== 216 ||
        bytes[bytes.length - 2] !== 255 ||
        bytes[bytes.length - 1] !== 217
      )
        fail("请发送有效的 JPEG 图片");
    }
    if (!text && !bytes) fail("请输入消息或选择图片");
    limit("chat" + user.id, 40);
    if (bytes) limit("chatImage" + user.id, 10);
    const totals = one(
      "select count(*) as n,coalesce(sum(length(image)),0) as bytes from room_messages where room=?",
      body.id,
    );
    if (totals.n >= 10000 || totals.bytes + (bytes?.length ?? 0) > 52428800)
      fail("本房间聊天记录已满，请新建房间继续聊天");
    const result = run(
      "insert into room_messages(room,user,nick,nonce,text,mime,image,created) values(?,?,?,?,?,?,?,?)",
      body.id,
      user.id,
      user.nick,
      body.nonce,
      text,
      bytes ? "image/jpeg" : null,
      bytes,
      Date.now(),
    );
    return one(
      `select ${columns} from room_messages where id=?`,
      result.lastInsertRowid,
    );
  }
  function image(id, user) {
    const message = one(
      "select room,mime,image from room_messages where id=?",
      id,
    );
    if (!message?.image) fail("图片不存在", 404);
    member(message.room, user);
    return message;
  }
  return { list, send, image };
}
