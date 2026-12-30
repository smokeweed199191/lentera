// Door VI: one function tool and the loop that runs it.
// Usage: npm run tool   (or npm run tool -- "Add a scarf for my sister to the gift list.")
// Write your own tool: add it to `tools` and to `runTool` below.
// Custom tools added for Door VI: read_gift_list and add_reminder.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import type OpenAI from "openai";
import { MODEL, createClient, loadConfig, systemMessage } from "./lib/client.js";
import { GIFTS_PATH, logTurn } from "./lib/log.js";

type Gift = { person: string; gift: string; added: string };
type Reminder = { text: string; when: string; added: string };

const REMINDERS_PATH = "data/reminders.json";
const TOOL_CALLS_PATH = "data/tool-calls.jsonl";

const tools: OpenAI.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "add_to_gift_list",
      description: "Add a gift idea for a person to the user's gift list.",
      parameters: {
        type: "object",
        properties: {
          person: { type: "string", description: "Who the gift is for" },
          gift: { type: "string", description: "The gift idea" },
        },
        required: ["person", "gift"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_gift_list",
      description:
        "Read the user's saved gift list. Optionally filter by person. Use it whenever the user asks what is on the gift list, or whether someone already has a gift.",
      parameters: {
        type: "object",
        properties: {
          person: { type: "string", description: "Optional. Only return gifts for this person, e.g. 'mom'." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_reminder",
      description: "Save a reminder for the user, with what to remember and when.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "What to remember" },
          when: { type: "string", description: "When the reminder is for, e.g. 'Dec 31' or 'New Year's Eve'" },
        },
        required: ["text", "when"],
      },
    },
  },
];

function readGifts(): Gift[] {
  return existsSync(GIFTS_PATH) ? (JSON.parse(readFileSync(GIFTS_PATH, "utf8")) as Gift[]) : [];
}

function readReminders(): Reminder[] {
  return existsSync(REMINDERS_PATH) ? (JSON.parse(readFileSync(REMINDERS_PATH, "utf8")) as Reminder[]) : [];
}

function runTool(name: string, rawArgs: string): string {
  if (name === "add_to_gift_list") {
    const args = JSON.parse(rawArgs || "{}") as Partial<Gift>;
    if (!args.person || !args.gift) return JSON.stringify({ ok: false, error: "person and gift are required" });
    const gifts = readGifts();
    gifts.push({ person: args.person, gift: args.gift, added: new Date().toISOString() });
    mkdirSync("data", { recursive: true });
    writeFileSync(GIFTS_PATH, JSON.stringify(gifts, null, 2));
    return JSON.stringify({ ok: true, count: gifts.length, list: gifts.map((g) => `${g.person}: ${g.gift}`) });
  }
  if (name === "read_gift_list") {
    const args = JSON.parse(rawArgs || "{}") as { person?: string };
    const gifts = readGifts();
    const want = args.person?.trim().toLowerCase();
    const picked = want ? gifts.filter((g) => g.person.toLowerCase().includes(want) || want.includes(g.person.toLowerCase())) : gifts;
    return JSON.stringify({
      ok: true,
      count: picked.length,
      filter: want ?? null,
      list: picked.map((g) => ({ person: g.person, gift: g.gift, added: g.added })),
    });
  }
  if (name === "add_reminder") {
    const args = JSON.parse(rawArgs || "{}") as Partial<Reminder>;
    if (!args.text || !args.when) return JSON.stringify({ ok: false, error: "text and when are required" });
    const reminders = readReminders();
    reminders.push({ text: args.text, when: args.when, added: new Date().toISOString() });
    mkdirSync("data", { recursive: true });
    writeFileSync(REMINDERS_PATH, JSON.stringify(reminders, null, 2));
    return JSON.stringify({ ok: true, count: reminders.length, reminders: reminders.map((r) => `${r.when}: ${r.text}`) });
  }
  return JSON.stringify({ ok: false, error: `unknown tool ${name}` });
}

const config = loadConfig();
const client = createClient(config);
const messages: OpenAI.ChatCompletionMessageParam[] = [
  {
    role: "system",
    content:
      `${systemMessage(config)} You can keep a gift list with the add_to_gift_list tool, look at the saved gift list with the read_gift_list tool, and save reminders with the add_reminder tool. ` +
      "When the user asks what is on the gift list, always call read_gift_list instead of guessing. " +
      "You remember the user's earlier conversations, including their Christmas Eve letter; use what you remember about the people they care about when you talk about gifts.",
  },
];

async function turn(text: string): Promise<void> {
  messages.push({ role: "user", content: text });
  logTurn("user", text);
  // The model may call tools a few times before it answers in words.
  for (let step = 0; step < 5; step++) {
    const res = await client.chat.completions.create({ model: MODEL, messages, tools });
    const msg = res.choices[0]?.message;
    if (!msg) return;
    messages.push(msg);
    const calls = msg.tool_calls ?? [];
    if (!calls.length) {
      const reply = msg.content ?? "";
      console.log(`${config.name}: ${reply}\n`);
      logTurn("assistant", reply);
      return;
    }
    for (const call of calls) {
      if (call.type !== "function") continue;
      const result = runTool(call.function.name, call.function.arguments);
      console.log(`  [tool] ${call.function.name}(${call.function.arguments}) -> ${result}`);
      mkdirSync("data", { recursive: true });
      appendFileSync(
        TOOL_CALLS_PATH,
        JSON.stringify({ timestamp: new Date().toISOString(), prompt: text, tool: call.function.name, arguments: call.function.arguments, result }) + "\n",
      );
      messages.push({ role: "tool", tool_call_id: call.id, content: result });
    }
  }
}

const once = process.argv.slice(2).join(" ").trim();
if (once) {
  await turn(once);
} else {
  console.log(`Ask ${config.name} to add something to your gift list. Type /exit to stop.`);
  console.log(`Try: Add a scarf for my sister to the gift list.\n`);
  const rl = createInterface({ input: stdin, output: stdout });
  while (true) {
    let text: string;
    try {
      text = (await rl.question("You: ")).trim();
    } catch {
      break;
    }
    if (!text) continue;
    if (text === "/exit" || text === "/quit") break;
    try {
      await turn(text);
    } catch (err) {
      console.error(`[error] ${(err as Error).message}`);
    }
  }
  rl.close();
}
