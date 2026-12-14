// End-to-end probe of the base-image rule in the running review-worker, through RabbitMQ.
// Publishes two review requests in the exact format the backend uses (review.go) and listens to
// their job events. No backend job exists for these ids, so no challenge is ever published.
//
//   docker compose exec -T review-worker node - < scripts/infra-tests/review-probe.js
//
// Expected:
//   bad  (FROM php:5.6-apache): verdict "invalid" with a blocking "imagen_base" finding and NO
//        "deepseek" progress event (the LLM is not called);
//   good (FROM <allowlisted>):  a "deepseek" progress event (it goes on to the LLM review), then a verdict.
const amqp = require('amqplib');
const crypto = require('crypto');

const url = process.env.RABBITMQ_URL;
const allowed = require('/app/src/allowed-images.json').images[0].image;
const files = (from) => [
  { path: 'Dockerfile', mime_type: 'text/plain', size: 0, binary: false,
    content: `${from}\nWORKDIR /app\nCOPY app.py .\nEXPOSE 80\nCMD ["python", "app.py"]\n` },
  { path: 'app.py', mime_type: 'text/x-python', size: 0, binary: false,
    content: 'from http.server import HTTPServer, SimpleHTTPRequestHandler\nHTTPServer(("0.0.0.0", 80), SimpleHTTPRequestHandler).serve_forever()\n' },
];
const artifact = (from) => ({
  domain: 'web', delivery_mode: 'container', name: 'Prueba de imagen base', port: 80,
  description: 'Reto de prueba para verificar la regla de imagenes base del revisor.',
  docker_image: 'prueba-imagen-base', difficulty: 'easy', max_time_minutes: 15, files: files(from),
});

async function run(name, from, needVerdictAfterLLM) {
  const conn = await amqp.connect(url);
  const ch = await conn.createChannel();
  const jobId = `probe-${name}-${crypto.randomUUID()}`;
  await ch.assertExchange('review_events', 'topic', { durable: true });
  const q = await ch.assertQueue('', { exclusive: true, autoDelete: true });
  await ch.bindQueue(q.queue, 'review_events', `job.${jobId}`);
  const events = [];
  const done = new Promise((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), needVerdictAfterLLM ? 200_000 : 30_000);
    ch.consume(q.queue, (m) => {
      const ev = JSON.parse(m.content.toString());
      events.push(ev);
      if (ev.event === 'verdict' || ev.event === 'error') { clearTimeout(timer); resolve(ev.event); }
    }, { noAck: true });
  });
  ch.sendToQueue('review_requests', Buffer.from(JSON.stringify({
    job_id: jobId, filename: `${name}.bundle.json`, inline_content: JSON.stringify(artifact(from)),
  })), { contentType: 'application/json', persistent: true });
  const end = await done;
  await conn.close();
  const stages = events.filter((e) => e.event === 'progress').map((e) => e.data.stage);
  const verdict = events.find((e) => e.event === 'verdict');
  const v = verdict ? verdict.data : null;
  return {
    case: name, from, end, stages, llmCalled: stages.includes('deepseek'),
    verdict: v && v.verdict, score: v && v.score,
    baseImageFindings: v ? v.findings.filter((f) => f.category === 'imagen_base').map((f) => ({ blocking: f.blocking, message: f.message })) : [],
    reason: v && v.classification_reason ? v.classification_reason.slice(0, 300) : '',
  };
}

(async () => {
  const bad = await run('bad', 'FROM php:5.6-apache', false);
  const good = await run('good', `FROM ${allowed}`, true);
  console.log(JSON.stringify({ bad, good }, null, 2));
  const ok = bad.verdict === 'invalid' && !bad.llmCalled && bad.baseImageFindings.some((f) => f.blocking)
    && good.llmCalled && good.baseImageFindings.length === 0;
  console.log(ok ? 'RESULT: PASS' : 'RESULT: FAIL');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
