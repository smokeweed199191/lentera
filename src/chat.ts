// Doors I and II: a streamed, multi-turn chat. Every turn goes to data/log.jsonl.
// Door II, "The Toy Factory": this file is now Lentera's Toy Workshop.
//   - a new system prompt (TOY_WORKSHOP_PROMPT below)
//   - new features: workshop commands (/help, /history, /log, /recap),
//     a scripted multi-turn mode (--script <file>, one user message per line),
//     and a per-session transcript saved to data/sessions/
//   - its own name: "Lentera's Toy Workshop" (the agent is still Lentera)
//
// Usage:
//   npm run chat                          interactive chat
//   npm run chat -- --script talk.txt     run a scripted multi-turn conversation
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type OpenAI from "openai";
import { MODEL, createClient, loadConfig } from "./lib/client.js";
import { LOG_PATH, logTurn, readLog } from "./lib/log.js";

const APP_NAME = "Lentera's Toy Workshop";

// Door II system prompt: replaces the starter's generic "friendly agent" prompt.
const TOY_WORKSHOP_PROMPT = [
  "You work in the Toy Workshop of the Advent of 0G calendar, where first versions are built.",
  "You are warm, curious and practical, like a toy maker who loves seeing an idea come to life.",
  "Keep the whole conversation in mind and refer back to what was said earlier when it helps.",
  "Answer in clear, friendly English, usually in a short paragraph or a few bullet points.",
  "When the user shares personal details, remember them and treat them with care.",
].join(" ");

const config = loadConfig();
const client = createClient(config);

function workshopSystemMessage(): string {
  return `Your name is ${config.name}. ${TOY_WORKSHOP_PROMPT}`;
}

const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: "system", content: workshopSystemMessage() }];

type Turn = { role: "user" | "assistant"; content: string; timestamp: string };
const session: Turn[] = [];
const sessionStarted = new Date();

function countLogLines(): number {
  return existsSync(LOG_PATH) ? readFileSync(LOG_PATH, "utf8").split("\n").filter((l) => l.trim()).length : 0;
}

function saveSession(): string | null {
  if (session.length === 0) return null;
  const dir = join("data", "sessions");
  mkdirSync(dir, { recursive: true });
  const stamp = sessionStarted.toISOString().replace(/[:.]/g, "-");
  const path = join(dir, `session-${stamp}.json`);
  writeFileSync(
    path,
    JSON.stringify(
      {
        app: APP_NAME,
        agent: config.name,
        model: MODEL,
        startedAt: sessionStarted.toISOString(),
        endedAt: new Date().toISOString(),
        messageCount: session.length,
        turns: session,
      },
      null,
      2,
    ) + "\n",
  );
  return path;
}

const HELP = [
  "Workshop commands:",
  "  /help      show this list",
  "  /history   show the messages of this session",
  "  /log       show how many turns data/log.jsonl holds",
  "  /recap     ask Lentera to recap this conversation so far (logged like any turn)",
  "  /exit      leave the workshop",
].join("\n");

/** Returns the text to send to the model, or null if the input was handled locally / should stop. */
function handleCommand(text: string): { send?: string; stop?: boolean } {
  switch (text) {
    case "/exit":
    case "/quit":
      return { stop: true };
    case "/help":
      console.log(HELP + "\n");
      return {};
    case "/history":
      if (session.length === 0) console.log("(no messages in this session yet)\n");
      for (const t of session) console.log(`[${t.timestamp}] ${t.role === "user" ? "You" : config.name}: ${t.content.trim()}`);
      console.log("");
      return {};
    case "/log": {
      const all = readLog();
      console.log(`${LOG_PATH}: ${countLogLines()} lines (${all.length} readable turns). This session: ${session.length} messages.\n`);
      return {};
    }
    case "/recap":
      return {
        send: "Please recap our conversation so far in three short bullet points, including anything personal I told you.",
      };
    default:
      if (text.startsWith("/")) {
        console.log(`Unknown command ${text}. Type /help for the list.\n`);
        return {};
      }
      return { send: text };
  }
}

async function converse(userText: string): Promise<boolean> {
  messages.push({ role: "user", content: userText });
  logTurn("user", userText);
  session.push({ role: "user", content: userText, timestamp: new Date().toISOString() });

  stdout.write(`${config.name}: `);
  let reply = "";
  try {
    const stream = await client.chat.completions.create({ model: MODEL, messages, stream: true });
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content ?? "";
      reply += delta;
      stdout.write(delta);
    }
  } catch (err) {
    console.error(`\n[error] ${(err as Error).message}`);
    messages.pop();
    session.pop();
    return false;
  }
  stdout.write("\n\n");

  messages.push({ role: "assistant", content: reply });
  logTurn("assistant", reply);
  session.push({ role: "assistant", content: reply, timestamp: new Date().toISOString() });
  return true;
}

async function handleLine(raw: string): Promise<"stop" | "ok"> {
  const text = raw.trim();
  if (!text) return "ok";
  const cmd = handleCommand(text);
  if (cmd.stop) return "stop";
  if (cmd.send) {
    stdout.write(`You: ${cmd.send}\n`);
    await converse(cmd.send);
  }
  return "ok";
}

function finish(): void {
  const path = saveSession();
  console.log(`\nSession over: ${session.length} messages in this session, ${countLogLines()} lines in ${LOG_PATH}.`);
  if (path) console.log(`Session transcript saved to ${path}.`);
}

const logBefore = countLogLines();
console.log(`Welcome to ${APP_NAME}. You are talking to ${config.name} on ${MODEL}.`);
console.log(`Every turn is saved to ${LOG_PATH} (currently ${logBefore} lines). Type /help for commands, /exit to stop.\n`);

const scriptFlag = process.argv.indexOf("--script");
if (scriptFlag !== -1) {
  const file = process.argv[scriptFlag + 1];
  if (!file || !existsSync(file)) {
    console.error(`--script needs a file with one user message per line.`);
    process.exit(1);
  }
  const lines = readFileSync(file, "utf8").split("\n");
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if ((await handleLine(line)) === "stop") break;
  }
  finish();
} else {
  const rl = createInterface({ input: stdin, output: stdout });
  rl.on("SIGINT", () => {
    rl.close();
    process.exit(0);
  });
  while (true) {
    let text: string;
    try {
      text = await rl.question("You: ");
    } catch {
      break; // input closed
    }
    if (!text.trim()) continue;
    // converse() prints "You:" itself only for commands; echo is already on screen for interactive input.
    const cmd = handleCommand(text.trim());
    if (cmd.stop) break;
    if (cmd.send) await converse(cmd.send);
  }
  rl.close();
  finish();
}
