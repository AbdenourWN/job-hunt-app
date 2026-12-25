/**
 * Sending email from your own address, through your mail provider's server (SMTP) with an app password: a
 * password your provider makes for one program, which you can revoke on its own. The app sends only when you
 * press Send in a confirm dialog. Gmail files what it sends this way in your Sent folder.
 */
import nodemailer, { type SendMailOptions } from "nodemailer";
import { z } from "zod";
import { PRESETS, SENDER_PROVIDERS, type SenderProvider } from "./presets";

export { PRESETS, SENDER_PROVIDERS, type Preset, type SenderProvider } from "./presets";

export interface MailSender {
  provider: SenderProvider;
  host: string;
  port: number;
  /** Your address: the From and the login. */
  address: string;
  /** The name people see next to it. */
  name: string;
  password: string;
  savedAt: string;
  /** When "Send a test to myself" last worked. */
  testedAt?: string | null;
}

/** What Settings sends: the password may be left empty to keep the saved one. */
export const SenderInput = z.object({
  provider: z.enum(SENDER_PROVIDERS),
  address: z.string().trim().toLowerCase().pipe(z.email("That doesn't look like an email address.")),
  name: z.string().trim().min(1, "Write the name people should see.").max(80),
  password: z.string().max(200),
  host: z.string().trim().max(200).optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
});
export type SenderInput = z.input<typeof SenderInput>;

/** The server and port for this input: the preset's, or yours for "other". */
export function serverOf(input: Pick<z.output<typeof SenderInput>, "provider" | "host" | "port">): { host: string; port: number } {
  if (input.provider !== "other") return { host: PRESETS[input.provider].host, port: PRESETS[input.provider].port };
  const host = input.host?.trim() ?? "";
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) throw new SendError("Write your provider's SMTP server, like smtp.example.com.");
  return { host, port: input.port ?? 587 };
}

/** Something went wrong sending, said in plain words. Never holds the password. */
export class SendError extends Error {}

export interface Mail {
  to: { name: string; address: string };
  subject: string;
  text: string;
  attachments?: { filename: string; path: string }[];
}

/** The part of a nodemailer transport the app uses: tests give a fake one. */
export interface Transport {
  verify(): Promise<unknown>;
  sendMail(mail: SendMailOptions): Promise<{ messageId?: string; accepted?: unknown[]; rejected?: unknown[] }>;
  close?(): void;
}
export type MakeTransport = (sender: MailSender) => Transport;

/** A connection to your provider's server. Port 465 is TLS from the start; any other port must switch to TLS (STARTTLS) or fail. */
export const smtpTransport: MakeTransport = (sender) =>
  nodemailer.createTransport({
    host: sender.host,
    port: sender.port,
    secure: sender.port === 465,
    requireTLS: sender.port !== 465,
    auth: { user: sender.address, pass: sender.password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });

/** What a nodemailer failure means, for you. */
export function plainError(err: unknown, sender: Pick<MailSender, "host" | "port" | "provider">): SendError {
  const e = err as { code?: string; responseCode?: number; response?: string; message?: string };
  const where = `${sender.host}:${sender.port}`;
  if (e.code === "EAUTH" || e.responseCode === 535 || e.responseCode === 534) {
    const gmail = sender.provider === "gmail" ? " Gmail needs an app password (with 2-Step Verification on), not your Google password." : " Use an app password, not your normal password.";
    return new SendError(`The mail server didn't take your address and app password.${gmail}`);
  }
  if (e.code === "EENVELOPE") return new SendError(`The mail server refused the address: ${(e.response ?? e.message ?? "").slice(0, 200)}`);
  if (e.code === "ETIMEDOUT" || e.code === "ECONNECTION" || e.code === "ESOCKET" || e.code === "EDNS" || e.code === "ECONNREFUSED")
    return new SendError(`Couldn't reach ${where}. Check the server and port, and your internet connection.`);
  if (e.code === "ETLS") return new SendError(`${where} doesn't offer a secure (TLS) connection, so the app won't send through it.`);
  if (e.responseCode && e.responseCode >= 400) return new SendError(`The mail server said: ${(e.response ?? e.message ?? "").slice(0, 200)}`);
  return new SendError(`Sending failed: ${(e.message ?? String(err)).slice(0, 200)}`);
}

/** Logs in to the server without sending anything: true, or a SendError. */
export async function checkSender(sender: MailSender, make: MakeTransport = smtpTransport): Promise<void> {
  const t = make(sender);
  try {
    await t.verify();
  } catch (err) {
    throw plainError(err, sender);
  } finally {
    t.close?.();
  }
}

/** Sends one email from you. Returns the Message-ID the server took it under. */
export async function sendMail(sender: MailSender, mail: Mail, make: MakeTransport = smtpTransport): Promise<string | null> {
  const t = make(sender);
  try {
    const info = await t.sendMail({
      from: { name: sender.name, address: sender.address },
      to: { name: mail.to.name, address: mail.to.address },
      subject: mail.subject,
      text: mail.text,
      attachments: mail.attachments,
    });
    if (info.rejected?.length) throw new SendError(`The mail server refused ${mail.to.address}.`);
    return info.messageId ?? null;
  } catch (err) {
    throw err instanceof SendError ? err : plainError(err, sender);
  } finally {
    t.close?.();
  }
}
