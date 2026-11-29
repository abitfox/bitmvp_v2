/**
 * ANALYST 点评 API（GLM）
 *
 * 定位（写实红线）：分数由规则算出、可复现；GLM 只生成「点评文案」，
 * 不参与打分、不产生交易决策。UI 上会明确标注「GLM 点评」。
 *
 * 读时生成 + 进程内缓存（10 分钟/代币）：tick 循环不碰 LLM，
 * 只有页面展开分析面板时才请求一次。
 *
 * 控制台同步输出：每次 AI 调用的请求、耗时、思考过程（reasoning）、
 * 点评内容都会完整打印到 dev server 的命令行，方便观察。
 *
 * Runtime: edge —— 与 copilot/chat 同理，避免 Node 10s 限制。
 */

export const runtime = "edge";
export const maxDuration = 30;

const GLM_BASE_URL = "https://open.bigmodel.cn/api/paas/v4";
const GLM_MODEL = "glm-5.3-flash";
const GLM_API_KEY = process.env.GLM_API_KEY;

interface InsightRequest {
  symbol?: string;
  total?: number;
  factors?: Array<{ label?: string; score?: number }>;
  liquidityUsd?: number | null;
  volumeH1?: number | null;
  buyPct?: number | null;
  changeH1?: number | null;
}

interface CacheEntry {
  comment: string;
  expiresAt: number;
}

/** edge isolate 内的尽力缓存（跨实例不共享，可接受） */
const memo = new Map<string, CacheEntry>();

/** 控制台同步输出：npm run dev 的命令行里可直接看到每次 AI 调用全过程 */
const log = (message: string): void => {
  const t = new Date().toISOString().slice(11, 23);
  console.log(`\n[terminal/insight · ${t}] ${message}`);
};

const SYSTEM_PROMPT = `你是 BitMVP Terminal 的 ANALYST agent，负责给短线 meme 代币写一句克制、专业的中文点评。
规则：
1. 不超过 60 个汉字，一句话到两句话，不要分点；
2. 只描述数据反映的短线状态（量能、买压、动能、流动性），可以点出风险；
3. 绝对禁止：给出买卖指令、承诺收益、夸大确定性；
4. 不使用表情符号和 markdown。`;

export async function POST(req: Request) {
  if (!GLM_API_KEY) {
    return Response.json(
      { ok: false, error: "点评服务未配置" },
      { status: 503 },
    );
  }

  let body: InsightRequest;
  try {
    body = (await req.json()) as InsightRequest;
  } catch {
    return Response.json({ ok: false, error: "请求体不是合法 JSON" }, { status: 400 });
  }

  const symbol = (body.symbol ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16);
  if (!symbol) {
    return Response.json({ ok: false, error: "缺少 symbol" }, { status: 400 });
  }

  const hit = memo.get(symbol);
  if (hit && hit.expiresAt > Date.now()) {
    const minsLeft = Math.max(1, Math.round((hit.expiresAt - Date.now()) / 60_000));
    log(`缓存命中 ${symbol} · ${minsLeft} 分钟内免调用 · 「${hit.comment}」`);
    return Response.json({ ok: true, data: { comment: hit.comment, cached: true } });
  }

  const factorSummary = (body.factors ?? [])
    .slice(0, 6)
    .map((f) => `${f.label ?? "?"}${f.score ?? "?"}`)
    .join(" ");

  log(
    `AI 调用 → $${symbol} · analyst ${body.total ?? "?"} 分 · [${factorSummary}]` +
      ` · 1h量 ${body.volumeH1 ?? "?"} · 买占 ${body.buyPct ?? "?"}% · 1h涨跌 ${body.changeH1 ?? "?"}%`,
  );

  const facts = {
    symbol,
    analystScore: body.total ?? null,
    factors: (body.factors ?? []).map((f) => ({ label: f.label, score: f.score ?? null })),
    liquidityUsd: body.liquidityUsd ?? null,
    volumeH1Usd: body.volumeH1 ?? null,
    h1BuyPct: body.buyPct ?? null,
    h1ChangePct: body.changeH1 ?? null,
    chain: "base",
  };

  try {
    const startedAt = Date.now();
    const upstream = await fetch(`${GLM_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${GLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: GLM_MODEL,
        stream: false,
        temperature: 0.7,
        // 推理模型会把 token 先花在思考上：额度给足，避免 content 被截成空
        max_tokens: 1024,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: `请点评这只代币（数据均为真实链上行情聚合）：${JSON.stringify(facts)}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => "");
      log(`上游错误 ${upstream.status} · ${detail.slice(0, 200)}`);
      console.error("[terminal/insight] upstream", upstream.status, detail.slice(0, 200));
      return Response.json({ ok: false, error: "点评服务暂时不可用" }, { status: 502 });
    }

    const payload = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const message = payload.choices?.[0]?.message;
    // 推理模型偶尔只回 reasoning：兜底取它（点评场景可接受）
    const content = (message?.content || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 160);
    const reasoning = (message?.reasoning_content || "").trim();

    // —— 同步输出到控制台：思考过程 + 点评内容 ——
    const ms = Date.now() - startedAt;
    const usageTag = payload.usage?.total_tokens != null ? ` · tokens ${payload.usage.total_tokens}` : "";
    log(`GLM 响应 $${symbol} · 耗时 ${(ms / 1000).toFixed(1)}s${usageTag}`);
    if (reasoning) {
      log(`【思考过程】\n${reasoning}`);
    } else {
      log(`【思考过程】（本轮模型未返回 reasoning_content）`);
    }
    log(`【点评内容】${content}`);

    if (!content) {
      return Response.json({ ok: false, error: "点评内容为空" }, { status: 502 });
    }

    memo.set(symbol, { comment: content, expiresAt: Date.now() + 10 * 60_000 });
    return Response.json({ ok: true, data: { comment: content, cached: false } });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    log(`调用失败 · ${msg}`);
    console.error("[terminal/insight] failed:", error);
    return Response.json({ ok: false, error: "点评服务暂时不可用" }, { status: 502 });
  }
}
