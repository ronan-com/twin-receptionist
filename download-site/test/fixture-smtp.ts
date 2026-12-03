// A disposable loopback SMTP receiver for installer tests. Messages stay in memory.
export function startFixtureSmtp() {
  const qp = (t: string) => Buffer.from(t.replace(/=\n/g, "").replace(/=([0-9A-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
  const mails: { to: string; data: string }[] = [];
  const smtp = Bun.listen<{ buf: string; data: boolean; to: string; body: string }>({
    hostname: "127.0.0.1", port: 0,
    socket: {
      open(s) { s.data = { buf: "", data: false, to: "", body: "" }; s.write("220 fake ESMTP\r\n"); },
      data(s, chunk) {
        s.data.buf += chunk.toString();
        let i: number;
        while ((i = s.data.buf.indexOf("\r\n")) >= 0) {
          const line = s.data.buf.slice(0, i);
          s.data.buf = s.data.buf.slice(i + 2);
          if (s.data.data) {
            if (line === ".") { s.data.data = false; mails.push({ to: s.data.to, data: qp(s.data.body) }); s.data.body = ""; s.write("250 queued\r\n"); }
            else s.data.body += line + "\n";
            continue;
          }
          const cmd = line.slice(0, 4).toUpperCase();
          if (cmd === "EHLO" || cmd === "HELO") s.write("250 fake\r\n");
          else if (cmd === "MAIL") s.write("250 ok\r\n");
          else if (cmd === "RCPT") { s.data.to = line.replace(/^RCPT TO:\s*<?([^>]*)>?.*$/i, "$1"); s.write("250 ok\r\n"); }
          else if (cmd === "DATA") { s.data.data = true; s.write("354 go\r\n"); }
          else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); }
          else s.write("250 ok\r\n");
        }
      },
    },
  });
  return { smtp, mails };
}
