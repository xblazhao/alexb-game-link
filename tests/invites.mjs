export async function makeCodes(url, password) {
  const send = (op, data, cookie = "") =>
    fetch(url + "/api/" + op, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const r = await send("login", { name: "admin", password });
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const { codes } = await (
    await send("admin", { op: "generate", count: 10 }, cookie)
  ).json();
  await send("logout", {}, cookie);
  return codes;
}
