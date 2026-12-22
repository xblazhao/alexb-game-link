import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import fs from "node:fs";
const ca = fs.readFileSync(
  new URL("../client/res/raw/alexb.crt", import.meta.url),
);
const local = "localhost:18788";
http
  .createServer((req, res) => {
    if (
      req.headers.host !== local ||
      (req.headers.origin && req.headers.origin !== "http://" + local) ||
      (req.headers["sec-fetch-site"] === "cross-site" && req.method !== "GET")
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    const upstream = https.request(
      {
        hostname: "selfhost.example.invalid",
        port: 8989,
        ca,
        checkServerIdentity: (_, cert) =>
          tls.checkServerIdentity("selfhost.example.invalid", cert),
        method: req.method,
        path: req.url,
        headers: {
          host: "selfhost.example.invalid:8989",
          origin: "https://selfhost.example.invalid:8989",
          "content-type": req.headers["content-type"] || "",
          "user-agent": req.headers["user-agent"] || "",
          cookie:
            req.headers.cookie?.match(/(?:^|; )(alex=[a-f0-9]{48})/)?.[1] || "",
        },
      },
      (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      },
    );
    upstream.on("error", (e) => {
      console.error(e.message);
      res.writeHead(502);
      res.end("Lobby unavailable");
    });
    req.pipe(upstream);
  })
  .listen(18788, "127.0.0.1");

