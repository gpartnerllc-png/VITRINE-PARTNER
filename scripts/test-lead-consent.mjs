import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const workerPath = new URL("worker/index.js", root);
const workerSource = (await readFile(workerPath, "utf8"))
  .replace(/^import .*;\r?$/gm, "")
  .replace("export default {", "const worker = {");

const catalogStub = `
const CATALOG = [{
  id: "imobi",
  name: "IMOBI",
  offers: [{ id: "site", label: "Site oficial", url: "https://imobi.droppfy.com" }],
}];
const findProduct = (id) => CATALOG.find((product) => product.id === id);
const CSP_HASH = "test";
`;

const { worker } = await import(
  `data:text/javascript;base64,${Buffer.from(`${catalogStub}\n${workerSource}\nexport { worker };`).toString("base64")}`
);

function createDb() {
  const batches = [];
  return {
    batches,
    prepare(sql) {
      const statement = {
        sql,
        params: [],
        bind(...params) {
          statement.params = params;
          return statement;
        },
      };
      return statement;
    },
    async batch(statements) {
      batches.push(statements.map((statement) => ({ sql: statement.sql, params: statement.params })));
      return statements.map(() => ({ success: true }));
    },
  };
}

function createKv() {
  const values = new Map();
  return {
    values,
    async get(key) {
      return values.get(key) ?? null;
    },
    async put(key, value) {
      values.set(key, value);
    },
  };
}

function createEnv(overrides = {}) {
  return {
    DB: createDb(),
    KV: createKv(),
    IP_SALT: "test-salt",
    WHATSAPP_HUB_URL: "https://hub.invalid",
    WHATSAPP_SERVICE_TOKEN: "service-token",
    ...overrides,
  };
}

function createExecution() {
  const pending = [];
  return {
    pending,
    waitUntil(promise) {
      pending.push(promise);
    },
    async drain() {
      await Promise.all(pending);
    },
  };
}

function leadPayload(overrides = {}) {
  return {
    name: "Cristian Silva",
    email: "cristian@gmail.com",
    phone: "(41) 99988-7766",
    productId: "imobi",
    offerId: "site",
    offerUrl: "https://imobi.droppfy.com",
    consent: true,
    company: "",
    elapsed: 5000,
    source: "vitrine",
    page: "/",
    ...overrides,
  };
}

async function submitLead(env, overrides = {}, hubStatus = 200) {
  const hubCalls = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    if (url.includes("cloudflare-dns.com")) {
      return Response.json({ Status: 0, Answer: [{ type: 15 }] });
    }
    if (url.endsWith("/api/whatsapp/send-template")) {
      hubCalls.push({ url, body: JSON.parse(options.body) });
      return new Response(JSON.stringify({ ok: hubStatus === 200 }), {
        status: hubStatus,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error(`Fetch inesperado: ${url}`);
  };

  const execution = createExecution();
  const response = await worker.fetch(
    new Request("https://droppfy.com/api/lead", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
      body: JSON.stringify(leadPayload(overrides)),
    }),
    env,
    execution,
  );
  await execution.drain();
  return { response, hubCalls };
}

test("lead sem opt-in de marketing não chama o hub nem registra consentimento de marketing", async () => {
  const env = createEnv();
  const { response, hubCalls } = await submitLead(env);

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(hubCalls.length, 0);
  assert.equal(env.DB.batches.length, 1);
  assert.equal(env.DB.batches[0].length, 1);
  assert.match(env.DB.batches[0][0].sql, /INSERT INTO leads/);
});

test("lead com opt-in literal registra evidência e envia payload allowlistado", async () => {
  const env = createEnv();
  const { response, hubCalls } = await submitLead(env, { marketingConsent: true });

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(hubCalls.length, 1);
  assert.equal(hubCalls[0].body.product, "vitrine");
  assert.equal(hubCalls[0].body.template, "droppfy_ecossistema");
  assert.equal(hubCalls[0].body.consent, true);
  assert.match(hubCalls[0].body.eventId, /^[0-9a-f-]{36}$/);

  assert.equal(env.DB.batches.length, 1);
  assert.equal(env.DB.batches[0].length, 2);
  const consentStatement = env.DB.batches[0][1];
  assert.match(consentStatement.sql, /INSERT INTO events/);
  assert.equal(consentStatement.params[1], "marketing_consent");
  const metadata = JSON.parse(consentStatement.params[4]);
  assert.equal(metadata.status, "granted");
  assert.equal(metadata.source, "lead_form");
  assert.equal(metadata.policyVersion, "2026-11-27");
  assert.match(metadata.phoneHash, /^[0-9a-f]{64}$/);
  assert.equal(metadata.leadId, env.DB.batches[0][0].params[0]);
});

test("consentimento textual não é aceito como opt-in", async () => {
  const env = createEnv();
  const { response, hubCalls } = await submitLead(env, { marketingConsent: "true" });

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(hubCalls.length, 0);
  assert.equal(env.DB.batches[0].length, 1);
});

test("consentimento de marketing ausente não é inferido", async () => {
  const env = createEnv();
  const { response, hubCalls } = await submitLead(env);

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(hubCalls.length, 0);
  assert.equal(env.DB.batches[0].length, 1);
});

test("falha do hub não derruba o cadastro nem remove a evidência", async () => {
  const env = createEnv();
  const { response, hubCalls } = await submitLead(env, { marketingConsent: true }, 503);

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(hubCalls.length, 1);
  assert.equal(env.DB.batches[0].length, 2);
});

test("consentimento obrigatório de tratamento continua bloqueando lead inválido", async () => {
  const env = createEnv();
  const { response, hubCalls } = await submitLead(env, { consent: false, marketingConsent: true });

  assert.equal(response.status, 422);
  assert.equal(hubCalls.length, 0);
  assert.equal(env.DB.batches.length, 0);
});

test("formulário mantém marketing opcional e envia o estado real da caixa", async () => {
  const template = await readFile(new URL("site/template.html", root), "utf8");
  const app = await readFile(new URL("app.js", root), "utf8");

  assert.match(template, /<input id="leadMarketingConsent" type="checkbox">/);
  assert.doesNotMatch(template, /<input id="leadMarketingConsent"[^>]*required/);
  assert.match(app, /leadForm\.reset\(\)/);
  assert.match(app, /marketingConsent: \$\("#leadMarketingConsent"\)\.checked/);
});

test("política de privacidade distingue o consentimento opcional de marketing", async () => {
  const build = await readFile(new URL("scripts/build-site.mjs", root), "utf8");
  assert.match(build, /consentimento opcional de marketing/);
  assert.match(build, /somente quando o consentimento opcional de marketing é marcado/);
});
