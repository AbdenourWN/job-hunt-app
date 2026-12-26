/**
 * Gmail, read-only, through Google's own API: connecting (Google's sign-in page, then a one-time answer to a
 * page on 127.0.0.1), and searching and reading messages. The app asks for gmail.readonly only, so it can
 * never send, delete or change an email. Your OAuth client (a "Desktop app" client of your own Google Cloud
 * project) is in private/google-oauth.json; revoke the app any time at myaccount.google.com/permissions.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { privateDir } from "@/profile/load";
import { htmlToText } from "@/lib/text";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const GOOGLE = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  gmail: "https://gmail.googleapis.com/gmail/v1/users/me",
};

/** Google stopped taking the connection (7 days in Testing mode, or you revoked it): connect again. */
export class GmailExpired extends Error {
  constructor() {
    super("Google no longer takes the Gmail connection: reconnect it in Settings → Email.");
  }
}

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export const oauthFile = () => process.env.JOB_HUNT_GOOGLE_OAUTH ?? path.join(privateDir(), "google-oauth.json");

/** Your OAuth client, or null when its file isn't there yet. */
export function readClient(): OAuthClient | null {
  try {
    const c = JSON.parse(readFileSync(/* turbopackIgnore: true */ oauthFile(), "utf8")) as Partial<OAuthClient>;
    return c.clientId && c.clientSecret ? { clientId: c.clientId, clientSecret: c.clientSecret } : null;
  } catch {
    return null;
  }
}

async function postForm(url: string, form: Record<string, string>) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form), signal: AbortSignal.timeout(15_000) });
  return { ok: res.ok, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

async function gmailGet<T>(accessToken: string, part: string): Promise<T> {
  const res = await fetch(`${GOOGLE.gmail}${part}`, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 401) throw new GmailExpired();
  if (!res.ok) throw new Error(`Gmail answered ${res.status}.`);
  return (await res.json()) as T;
}

// The one connection being made, if any: a new Connect replaces it.
let waiting: Server | null = null;

/**
 * Starts connecting: listens once on 127.0.0.1 (a port the system picks) for Google's answer and returns the
 * address of Google's sign-in page. When you approve read-only access there, Google sends your browser back to
 * that port; the app trades the one-time code for a lasting token, learns your address, and calls `onConnected`.
 * It gives up after 10 minutes.
 */
export async function startConnect(onConnected: (link: { refreshToken: string; email: string }) => void): Promise<string> {
  const client = readClient();
  if (!client) throw new Error(`Put your OAuth client in ${oauthFile()} first.`);
  waiting?.close();
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  let redirectUri = "";

  const page = (title: string, text: string) =>
    `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;background:#0f1420;color:#e6e9f2;display:grid;place-items:center;height:90vh"><div><h1 style="font-size:22px">${title}</h1><p>${text}</p><p><a style="color:#9fb0ff" href="${process.env.JOB_HUNT_URL ?? "http://127.0.0.1:3000"}/settings?tab=gmail">Back to Job Hunt</a></p></div>`;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", redirectUri);
    if (url.searchParams.get("state") !== state) return void res.writeHead(404).end();
    const done = (title: string, text: string) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page(title, text));
      server.close();
      if (waiting === server) waiting = null;
    };
    const code = url.searchParams.get("code");
    if (!code) return done("Gmail isn't connected", "Google didn't give access. Press Connect Gmail to try again.");
    try {
      const { ok, body } = await postForm(GOOGLE.token, { code, client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier });
      const scopes = String(body.scope ?? "").split(" ");
      if (!ok || typeof body.refresh_token !== "string" || typeof body.access_token !== "string") throw new Error("Google didn't give a lasting token.");
      if (!scopes.includes(GMAIL_SCOPE)) throw new Error("Read-only Gmail access wasn't granted.");
      const profile = await gmailGet<{ emailAddress: string }>(body.access_token, "/profile");
      onConnected({ refreshToken: body.refresh_token, email: profile.emailAddress });
      done("Gmail is connected", `The app can now read ${profile.emailAddress}, and only read it. You can close this tab.`);
    } catch (err) {
      done("Gmail isn't connected", `${(err as Error).message} Press Connect Gmail to try again.`);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  waiting = server;
  setTimeout(() => server.close(), 10 * 60_000).unref();

  const auth = new URL(GOOGLE.auth);
  auth.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return auth.toString();
}

/** A short-lived key for Gmail from the lasting token. GmailExpired when Google no longer takes it. */
export async function accessToken(refreshToken: string): Promise<string> {
  const client = readClient();
  if (!client) throw new Error(`Your OAuth client isn't in ${oauthFile()}.`);
  const { ok, body } = await postForm(GOOGLE.token, { refresh_token: refreshToken, client_id: client.clientId, client_secret: client.clientSecret, grant_type: "refresh_token" });
  if (!ok && body.error === "invalid_grant") throw new GmailExpired();
  if (!ok || typeof body.access_token !== "string") throw new Error(`Google didn't give a key for Gmail (${String(body.error ?? "no answer")}).`);
  return body.access_token;
}

/** Tells Google to drop the token. Best effort: you can also revoke it in your Google account. */
export async function revoke(refreshToken: string): Promise<void> {
  await postForm(GOOGLE.revoke, { token: refreshToken }).catch(() => undefined);
}

/** The ids of the messages a Gmail search finds, newest first, at most `max`. */
export async function searchMessages(token: string, q: string, max = 50): Promise<{ id: string; threadId: string }[]> {
  const found = await gmailGet<{ messages?: { id: string; threadId: string }[] }>(token, `/messages?${new URLSearchParams({ q, maxResults: String(max) })}`);
  return found.messages ?? [];
}

export interface MailMessage {
  gmailId: string;
  threadId: string | null;
  from: string;
  subject: string;
  receivedAt: string;
  /** The message's text, plain: its text part, or its HTML part as text. */
  text: string;
}

interface Part {
  mimeType?: string;
  body?: { data?: string };
  parts?: Part[];
  headers?: { name: string; value: string }[];
}

const decode = (data: string) => Buffer.from(data, "base64url").toString("utf8");

function textOf(part: Part, type: string): string | null {
  if (part.mimeType === type && part.body?.data) return decode(part.body.data);
  for (const p of part.parts ?? []) {
    const found = textOf(p, type);
    if (found) return found;
  }
  return null;
}

/** One message: who sent it, its subject, when it came and its text. */
export async function readMessage(token: string, id: string): Promise<MailMessage> {
  const m = await gmailGet<{ id: string; threadId?: string; internalDate?: string; snippet?: string; payload: Part }>(token, `/messages/${encodeURIComponent(id)}?format=full`);
  const header = (name: string) => m.payload.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";
  const html = textOf(m.payload, "text/html");
  return {
    gmailId: m.id,
    threadId: m.threadId ?? null,
    from: header("from"),
    subject: header("subject") || "(no subject)",
    receivedAt: new Date(Number(m.internalDate) || Date.now()).toISOString(),
    text: textOf(m.payload, "text/plain") ?? (html ? htmlToText(html) : (m.snippet ?? "")),
  };
}

/** A message in Gmail, for "Open in Gmail". */
export const gmailLink = (gmailId: string) => `https://mail.google.com/mail/u/0/#all/${gmailId}`;
