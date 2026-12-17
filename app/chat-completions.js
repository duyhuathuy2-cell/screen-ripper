const { conversation } = require("./conversation");
const { Speech } = require("./speech");
const { readMessage } = require("./chat-stream");
const { instructions } = require("./realtime");
const { tool, validate, LocalCommands } = require("./commands");

// This check only adds a hint to the displayed answer. Some gateways leave
// a closing tool tag and an extra brace after the JSON. Never dispatch it.
function desktopAsText(content) {
  const text = content.trim();
  if (!text.startsWith("{") && !text.startsWith("<tool_call>")) return false;
  try {
    const plan = JSON.parse(
      text.replace(/^<tool_call>/, "").replace(/}}?\s*<\/tool_call>$/, "}"),
    );
    if (Object.keys(plan).length !== 1) return false;
    validate(plan.steps);
    return true;
  } catch {
    return false;
  }
}

// A rejected request can quote the Authorization header, for example when the
// key contains a line break. Match only known causes. Never show the raw error.
function requestFailure(error) {
  if (error?.name === "TimeoutError") return "{provider} timed out. Try again.";
  switch (error?.cause?.code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "Could not resolve {provider}. Check your network and DNS.";
    case "ECONNREFUSED":
      return "The {provider} connection was refused. Check your network or proxy settings.";
    case "ENETUNREACH":
    case "EHOSTUNREACH":
    case "ENETDOWN":
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
      return "Could not reach {provider}. Check your network or proxy settings.";
    case "CERT_NOT_YET_VALID":
    case "CERT_HAS_EXPIRED":
    case "CERT_REVOKED":
    case "CERT_UNTRUSTED":
    case "CERT_REJECTED":
    case "CERT_SIGNATURE_FAILURE":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_GET_ISSUER_CERT":
    case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return "Could not verify the {provider} server certificate. Check your device clock or contact your network administrator.";
    default:
      return "{provider} request failed. Check your network and API key.";
  }
}

class ChatCompletions {
  constructor(key, callbacks, request = fetch) {
    Object.assign(this, callbacks);
    this.shortcuts ??= new LocalCommands();
    this.key = key;
    this.request = request;
    this.history = [];
    this.rate = this.constructor.rate;
    this.speech = new Speech(
      () => {
        this.interrupt();
        this.spokenTarget = this.voiceTarget?.();
        this.inputTarget = this.keyboardTarget?.();
        this.status("Listening…");
      },
      (audio, pending) => this.ask(null, audio, pending),
      this.prepare,
      this.rate,
    );
  }
  audio(data) {
    this.speech.push(data);
  }
  async ask(text, audio, pending) {
    if (this.closed) return;
    this.turn?.abort();
    const { label } = this.constructor;
    const endpoint = this.constructor.endpoint ?? this.endpoint;
    const turn = pending?.controller ?? new AbortController();
    this.turn = turn;
    try {
      if ((audio && this.speech.recognize) || pending?.streamFinal) {
        this.arm();
        if (!pending?.streamFinal) {
          this.status("Transcribing locally…");
          text = await this.speech.transcript(audio, turn.signal, pending);
        }
        if (turn.signal.aborted) return;
        if (text) this.partial?.(text);
        if (!text) return this.done("Listening…");
        if (this.stopPhrase?.(text)) return this.endVoice?.();
        if (
          !/^(?:选|选择|打开)第?[一二三四五12345]个[。！!]?$/u.test(
            text.replace(/\s/g, ""),
          )
        )
          this.clearAppChoices?.();
        const volume = this.volume?.(text);
        if (volume) {
          const result = await volume;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        const closing = this.windowCommand?.(text, this.spokenTarget);
        if (closing) {
          const result = await closing;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        const workflow = this.workflow?.(text);
        if (workflow) {
          const result = await workflow;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        const step = this.shortcuts.match(text, this.language);
        const numbered = this.numbers?.(text);
        if (numbered) {
          const result = await numbered;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        if (step) {
          const result = await this.act(
            validate([step]),
            true,
            this.inputTarget,
          );
          if (turn.signal.aborted) return;
          this.shortcuts.completed(step);
          this.done(result || "Done · " + text);
          return;
        }
        const opening = this.desktopLaunch?.(text);
        if (opening) {
          const result = await opening;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        if (this.point && (await this.point(text))) {
          if (!turn.signal.aborted) this.done("Marked");
          return;
        }
        if (turn.signal.aborted) return;
        audio = null;
      }
      if (
        !audio &&
        this.namedClick &&
        /^(?:(?:[请請]你?|麻烦你?|麻煩你?)?(?:你?帮我|你?幫我|给我|給我)?[，, ]*(?:点|點|单击|單擊|按一下)|(?:please )?click )/i.test(
          text?.trim(),
        ) &&
        text.length <= 58 &&
        !/上方|下方|左侧|右侧|右上|右下|左上|左下|这一行|然后|接着|之后|第[一二三四五六七八九十0-9]/.test(
          text,
        )
      ) {
        this.arm();
        this.status("Looking…");
        const result = await this.namedClick(text, turn.signal);
        if (turn.signal.aborted) return;
        if (result) {
          this.done(result);
          return;
        }
      }
      const dialogue =
        !audio && conversation(text, this.history, this.preferences);
      const messages = dialogue || [
        { role: "system", content: instructions + "\n" + this.preferences },
        ...this.history,
      ];
      const prompt = audio
        ? {
            type: "input_audio",
            input_audio: { format: "wav", data: audio.split(",")[1] },
          }
        : { type: "text", text };
      const seen = new Set();
      let correctingMove = false;
      for (let i = 0; i < 20; i++) {
        this.arm();
        if (!dialogue) {
          this.status("Looking…");
          const url = await this.frame();
          if (turn.signal.aborted) return;
          const hint = this.observe && (await this.observe(url));
          if (turn.signal.aborted) return;
          const content = [
            i
              ? { type: "text", text: "Updated screen after your actions." }
              : prompt,
            ...(hint ? [{ type: "text", text: hint }] : []),
            { type: "image_url", image_url: { url } },
          ];
          messages.push({ role: "user", content });
        }
        this.status("Thinking…");
        const requestSignal = AbortSignal.any([
          turn.signal,
          AbortSignal.timeout(90000),
        ]);
        const res = await this.request(endpoint, {
          method: "POST",
          redirect: "error",
          signal: requestSignal,
          headers: {
            ...(this.key ? { Authorization: "Bearer " + this.key } : {}),
            "Content-Type": "application/json",
            ...this.constructor.headers,
          },
          body: JSON.stringify({
            model: this.model,
            ...(this.constructor.stream ? { stream: true } : {}),
            messages,
            tools: dialogue
              ? undefined
              : [
                  {
                    type: "function",
                    function: {
                      name: tool.name,
                      description: tool.description,
                      parameters: tool.parameters,
                    },
                  },
                ],
            ...this.options?.(),
          }),
        })
          .finally(() => {
            // Only the guard keeps an image for the pending target check.
            // Never carry screenshots or control labels into the next round.
            if (!dialogue) messages.at(-1).content.splice(1);
          })
          .catch((e) => {
            throw Error(this.failure(e));
          });
        if (!res.ok)
          throw Error(
            {
              401: "Check your " + label + " API key.",
              402: label + " needs more credits.",
              429: label + " rate limit reached. Try again shortly.",
            }[res.status] ||
              label + " returned " + res.status + ". Check model availability.",
          );
        const message = await readMessage(
          res,
          requestSignal,
          (partial) => {
            if (!turn.signal.aborted) this.status(partial);
          },
          label,
        );
        if (turn.signal.aborted) return;
        if (!message) throw Error("No response from " + label + ".");
        if (!message.tool_calls?.length) {
          if (correctingMove)
            return this.done(
              "未点击。无法确认按钮位置，请将鼠标放在目标上说“点击这里”。",
            );
          if (typeof message.content !== "string" || !message.content.trim())
            throw Error("No answer from this model.");
          this.history = [
            ...this.history,
            { role: "user", content: text || "Previous spoken request" },
            { role: "assistant", content: message.content },
          ].slice(-8);
          let answer = message.content;
          if (!dialogue && desktopAsText(answer)) {
            const hint =
              "These steps came back as text and didn’t run. Choose a model that supports native tool calls.";
            answer += "\n\n" + (this.tr?.(hint) ?? hint);
          }
          this.done(answer);
          return;
        }
        if (
          dialogue ||
          message.tool_calls.length !== 1 ||
          !message.tool_calls[0]?.id ||
          message.tool_calls[0].function?.name !== tool.name
        )
          throw Error("Unsupported tool request.");
        const call = message.tool_calls[0];
        if (typeof call.id !== "string" || seen.has(call.id))
          throw Error("Paused · Duplicate tool request.");
        seen.add(call.id);
        let parsed;
        try {
          parsed = JSON.parse(call.function.arguments);
        } catch {
          throw Error("Invalid tool arguments from " + label + ".");
        }
        const steps = validate(parsed?.steps);
        if ((i === 0 || correctingMove) && this.needsClickPlan?.(text, steps)) {
          if (correctingMove)
            return this.done("未点击。请将鼠标放在目标上说“点击这里”。");
          correctingMove = true;
          messages.push(message, {
            role: "tool",
            tool_call_id: call.id,
            content:
              "没有执行 move。请按最新截图核对目标，若能确认，只返回一步带 x 和 y 的 click，无法确认则停止。",
          });
          continue;
        }
        if (
          correctingMove &&
          (steps.length !== 1 ||
            steps[0].action !== "click" ||
            steps[0].x == null)
        )
          return this.done(
            "未点击。无法确认按钮位置，请将鼠标放在目标上说“点击这里”。",
          );
        const planned = this.calibrate
          ? await this.calibrate(steps, text, turn.signal)
          : steps;
        if (turn.signal.aborted) return;
        const result = await this.act(planned);
        if (turn.signal.aborted) return;
        const receipt =
          (i === 0 || correctingMove) &&
          this.clickReceipt?.(text, parsed.steps);
        if (correctingMove && !receipt)
          return this.done("已发送一次点击，请检查窗口是否关闭。");
        if (receipt) {
          this.done(receipt);
          return;
        }
        messages.push(message, {
          role: "tool",
          tool_call_id: call.id,
          content: result || "Executed",
        });
      }
      throw Error("Paused after 20 steps.");
    } catch (e) {
      if (turn.signal.aborted) return;
      const message = e?.name === "TimeoutError" ? this.failure(e) : e.message;
      if (this.keepListening?.()) {
        this.shortcuts.reset();
        this.done(message);
      } else this.fail(message);
    }
  }
  failure(error) {
    const text = requestFailure(error);
    const values = { provider: this.constructor.label };
    return (
      this.tr?.(text, values) ?? text.replace("{provider}", values.provider)
    );
  }
  interrupt() {
    this.turn?.abort();
    this.speech.reset();
    this.cancel();
  }
  close() {
    this.closed = true;
    this.turn?.abort();
    this.speech.reset();
    this.history = [];
  }
  fail(message) {
    if (this.closed) return;
    this.close();
    this.error(message);
  }
}
module.exports = ChatCompletions;
