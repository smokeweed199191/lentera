# Lentera

Lentera is a local command line agent for [Advent of 0G](https://advent.0g.ai), with long-term memory on [0GM-2.0](https://pc.0g.ai/models/0gm-2.0). It chats in "Lentera's Toy Workshop", recalls saved conversations, keeps a gift list and stores reminders. Built on the [Advent of 0G starter kit](https://github.com/0gfoundation/advent-of-0g-starter).

## Setup

Requires Node.js 22 or newer.

```sh
git clone https://github.com/smokeweed199191/lentera.git
cd lentera
npm ci
cp .env.example .env
```

Create your own API key at [pc.0g.ai](https://pc.0g.ai/dashboard/api-keys) and set `ZG_API_KEY` in `.env`. All requests use `0gm-2.0` and send `X-0G-Source-Id: advent-of-0g`, configured in `agent.config.json`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run chat` | Start a streamed chat. Type `/help`, `/history`, `/log`, `/recap` or `/exit`. |
| `npm run chat -- --script talk.txt` | Run a scripted conversation, with one user message per line. |
| `npm run save` | Save the chat log to long-term memory after confirming the estimated cost. |
| `npm run save -- --with samples/a-christmas-carol.txt samples/the-cricket-on-the-hearth.txt` | Save the chat log together with additional files. |
| `npm run ask -- "What was my Christmas wish?"` | Ask one question about saved memory in a fresh conversation. |
| `npm run tool -- "What is on my gift list?"` | Use Lentera's tools. Run `npm run tool` without arguments for interactive mode. |
| `npm run clear` | Permanently delete all memory under the API key's account, after confirmation. |
| `npm test` | Run offline unit tests. |
| `npm run typecheck` | Check TypeScript types. |

The save command asks for confirmation before sending and requires more than 65,536 tokens in a multi-turn call. Combine the chat log with your own files or the two sample stories to reach that size.

## Tools

Defined in `src/tool.ts`:

- `add_to_gift_list`: add a gift idea for someone.
- `read_gift_list`: read the gift list, optionally filtered by person.
- `add_reminder`: save a reminder and when it is for.

For example:

```sh
npm run tool -- "Add a scarf for my sister to the gift list."
npm run tool -- "Remind me to plan New Year's Day on December 31."
```

## Privacy

Run Lentera locally with your own key. Memory belongs to the account behind that key, and anyone chatting with the same account shares that memory. Unused memory expires after 30 days.

The API key goes in `.env`. Chat logs, session transcripts, gifts and reminders are stored in `data/`. Both `.env` and `data/` are excluded by `.gitignore`.

## License

[MIT](LICENSE)
