import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import os from "node:os";
import path from "node:path";
import nodemailer from "nodemailer";
import { afterEach, describe, expect, it } from "vitest";
import { checkSender, PRESETS, sendMail, SendError, serverOf, smtpTransport, type MailSender, type MakeTransport } from "./send";

/** A mail server on this computer that takes or refuses the login and keeps what it's sent. No real email goes anywhere. */
function fakeSmtp(auth: "ok" | "fail"): Promise<{ port: number; server: Server; data: string[] }> {
  const data: string[] = [];
  const server = createServer((sock) => {
    sock.write("220 fake.example ESMTP\r\n");
    let inData = false;
    let rest = "";
    sock.on("data", (chunk) => {
      rest += chunk.toString("utf8");
      let i: number;
      while ((i = rest.indexOf("\r\n")) >= 0) {
        const line = rest.slice(0, i);
        rest = rest.slice(i + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            sock.write("250 2.0.0 queued\r\n");
          } else data.push(line);
          continue;
        }
        const cmd = line.toUpperCase();
        if (cmd.startsWith("EHLO")) sock.write("250-fake.example\r\n250 AUTH PLAIN\r\n");
        else if (cmd.startsWith("AUTH")) sock.write(auth === "ok" ? "235 2.7.0 Accepted\r\n" : "535 5.7.8 Username and Password not accepted\r\n");
        else if (cmd.startsWith("MAIL") || cmd.startsWith("RCPT") || cmd.startsWith("RSET")) sock.write("250 OK\r\n");
        else if (cmd === "DATA") {
          inData = true;
          sock.write("354 Go ahead\r\n");
        } else if (cmd === "QUIT") sock.end("221 Bye\r\n");
        else sock.write("502 Not here\r\n");
      }
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ port: (server.address() as { port: number }).port, server, data })));
}

let servers: Server[] = [];
afterEach(() => {
  servers.forEach((s) => s.close());
  servers = [];
});

const sender = (port: number, provider: MailSender["provider"] = "gmail"): MailSender => ({ provider, host: "127.0.0.1", port, address: "test.person@example.com", name: "Test Person", password: "abcdefghijklmnop", savedAt: "2026-12-24T10:00:00Z" });
// The fake server has no TLS: these tests let the connection stay plain, which the app itself never does.
const plain: MakeTransport = (s) => nodemailer.createTransport({ host: s.host, port: s.port, secure: false, ignoreTLS: true, auth: { user: s.address, pass: s.password } });

describe("sending email", () => {
  it("knows the providers' servers, and wants a real server name for another provider", () => {
    expect(serverOf({ provider: "gmail" })).toEqual({ host: "smtp.gmail.com", port: 465 });
    expect(serverOf({ provider: "icloud" })).toEqual({ host: "smtp.mail.me.com", port: 587 });
    expect(PRESETS.gmail.passwordUrl).toBe("https://myaccount.google.com/apppasswords");
    expect(serverOf({ provider: "other", host: "smtp.example.com", port: 2525 })).toEqual({ host: "smtp.example.com", port: 2525 });
    expect(serverOf({ provider: "other", host: "smtp.example.com" })).toEqual({ host: "smtp.example.com", port: 587 });
    expect(() => serverOf({ provider: "other", host: "not a server" })).toThrow(SendError);
  });

  it("says in plain words when the server won't take the address and app password, and never repeats the password", async () => {
    const smtp = await fakeSmtp("fail");
    servers.push(smtp.server);
    const err = await checkSender(sender(smtp.port), plain).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SendError);
    expect((err as Error).message).toBe("The mail server didn't take your address and app password. Gmail needs an app password (with 2-Step Verification on), not your Google password.");
    expect((err as Error).message).not.toContain("abcdefghijklmnop");
  });

  it("says when it can't reach the server", async () => {
    const smtp = await fakeSmtp("ok");
    const port = smtp.port;
    await new Promise((r) => smtp.server.close(r));
    const err = await checkSender(sender(port), plain).catch((e: unknown) => e);
    expect((err as Error).message).toBe(`Couldn't reach 127.0.0.1:${port}. Check the server and port, and your internet connection.`);
  });

  it("won't log in over a connection that stays plain: a port other than 465 must switch to TLS", async () => {
    const smtp = await fakeSmtp("ok");
    servers.push(smtp.server);
    const err = await checkSender(sender(smtp.port), smtpTransport).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SendError);
    expect((err as Error).message).toBe(`127.0.0.1:${smtp.port} doesn't offer a secure (TLS) connection, so the app won't send through it.`);
    expect(smtp.data).toEqual([]);
  });

  it("sends from your name and address, to theirs, with the subject, text and CV", async () => {
    const smtp = await fakeSmtp("ok");
    servers.push(smtp.server);
    const cv = path.join(mkdtempSync(path.join(os.tmpdir(), "job-hunt-send-")), "Test Person - CV.pdf");
    writeFileSync(cv, "%PDF-1.4 test");
    const id = await sendMail(sender(smtp.port), { to: { name: "Dana Tester", address: "dana@acme.example" }, subject: "Graduate developer", text: "Hello Dana,\n\nA short note.", attachments: [{ filename: "Test Person - CV.pdf", path: cv }] }, plain);
    expect(id).toMatch(/^<.+@.+>$/);
    const raw = smtp.data.join("\n");
    expect(raw).toContain("From: Test Person <test.person@example.com>");
    expect(raw).toContain("To: Dana Tester <dana@acme.example>");
    expect(raw).toContain("Subject: Graduate developer");
    expect(raw).toContain("Hello Dana,");
    expect(raw).toContain('filename="Test Person - CV.pdf"');
  });
});
