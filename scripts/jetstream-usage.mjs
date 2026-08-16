#!/usr/bin/env node
// 書き捨て: Jetstream の post から via がパターンに一致するものを TSV で吐くだけ
//   node scripts/jetstream-usage.mjs [--since=24h] [--pattern=flyfree]
// stdout: 時刻 \t via \t did \t url \t 本文 / stderr: 接続状況

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')),
)
const pattern = new RegExp(args.pattern ?? 'flyfree', 'i')
const span = { m: 60_000, h: 3_600_000, d: 86_400_000 }
const [, n, unit] = args.since?.match(/^(\d+)([mhd])$/) ?? []
let cursorMs = n ? Date.now() - n * span[unit] : null

process.stdout.on('error', () => process.exit(0))

const connect = () => {
  const url = `wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post${cursorMs ? `&cursor=${cursorMs * 1000}` : ''}`
  const ws = new WebSocket(url)
  console.error(cursorMs ? `replaying from ${new Date(cursorMs).toISOString()}` : 'listening (live)')

  ws.addEventListener('message', (ev) => {
    const { did, commit, time_us } = JSON.parse(ev.data)
    cursorMs = Math.floor(time_us / 1000)
    if (commit?.operation !== 'create' || !pattern.test(commit.record?.via ?? '')) return
    console.log(
      [
        new Date(cursorMs).toISOString(),
        commit.record.via,
        did,
        `https://bsky.app/profile/${did}/post/${commit.rkey}`,
        (commit.record.text ?? '').replace(/\s+/g, ' '),
      ].join('\t'),
    )
  })

  ws.addEventListener('close', () => setTimeout(connect, 3000))
  ws.addEventListener('error', (e) => console.error('ws error:', e.message ?? e))
}

connect()
