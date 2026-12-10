export const createUiEditorPasteModule = ({
  IS_S1P_TEST_MODE,
  s1pRecordDiagnosticEvent,
  showMessage,
  getGlobalToastRoot,
}) => {
  // --- 剪贴板图片上传兼容补丁 ---
  // 论坛快速回复上传器把 paste 绑定在 document.body 上，并固定把附件代码写进
  // #fastpostmessage；浮动回复弹窗（#fwin_content_reply）的 #postmessage 没有自己的上传器。
  // 弹窗内粘贴图片时始终接管：复用论坛上传接口与页面内的 uid/hash，
  // 上传成功后把附件代码插入弹窗光标处，并把 attachnew 字段补进弹窗表单。
  // 底部快速回复框（#fastpostmessage）仍由论坛原生上传器处理正常大小的图片；
  // 只有超过论坛限制、原生上传器会直接报错的图片才由本脚本接管（压缩后再上传）。
  const S1P_REPLY_IMAGE_PASTE_POPUP_ID = "fwin_content_reply";
  const S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID = "postmessage";
  const S1P_REPLY_IMAGE_PASTE_FORM_ID = "postform";
  // 同一套快速回复结构也用于版块列表页的快速发帖框（forumdisplay_fastpost），
  // 因此 #fastpostmessage / #fastpostform 的接管在那两个页面都会生效。
  const S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID = "fastpostmessage";
  const S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID = "fastpostform";
  const S1P_REPLY_IMAGE_PASTE_UPLOAD_TIMEOUT_MS = 30000;
  const S1P_REPLY_IMAGE_PASTE_MAX_QUEUE = 8;
  const S1P_IMAGE_PASTE_UPLOADING_TEXT = "图片上传中，请稍候…";
  const S1P_REPLY_IMAGE_PASTE_ATTACH_FIELD_KEYS = Object.freeze(["description", "readperm", "price"]);
  const S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS = Object.freeze({"image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp"});
  const S1P_REPLY_IMAGE_PASTE_UPLOAD_STATUS_MESSAGES = Object.freeze({1: "不支持此类扩展名", 2: "服务器限制无法上传那么大的附件", 3: "用户组限制无法上传那么大的附件", 4: "不支持此类扩展名", 5: "文件类型限制无法上传那么大的附件", 6: "今日您已无法上传更多的附件", 7: "请选择图片文件", 8: "附件文件无法保存", 9: "没有合法的文件被上传", 10: "非法操作", 11: "今日您已无法上传那么大的附件", 12: "因文件名包含敏感词而无法提交", 13: "服务器限制无法上传分辨率过高的附件"});

  let s1pReplyImagePasteInitialized = false;
  let s1pReplyImagePasteUploadConfigCache = null;

  const parseS1pReplyImagePasteUploadConfig = (scriptText) => {
    const text = typeof scriptText === "string" ? scriptText : "";
    const urlMatch = text.match(/upload_url\s*:\s*["']([^"']+)["']/);
    const uidMatch = text.match(/["']uid["']\s*:\s*["']?(\d+)["']?/);
    const hashMatch = text.match(
      /["']hash["']\s*:\s*["']([0-9a-fA-F]{16,64})["']/
    );
    if (!urlMatch || !uidMatch || !hashMatch) {
      return null;
    }
    const maxSizeMatch = text.match(/file_size_limit\s*:\s*["']?(\d+)/);
    return {
      uploadUrl: urlMatch[1],
      uid: uidMatch[1],
      hash: hashMatch[1],
      maxSizeKb: maxSizeMatch ? Number(maxSizeMatch[1]) : 0,
      isFastpost: /uploadFrom\s*:\s*["']fastpost["']/.test(text),
    };
  };

  const resolveS1pReplyImagePasteUploadUrl = (rawUrl, baseHref) => {
    try {
      const base =
        typeof baseHref === "string" && baseHref
          ? new URL(baseHref)
          : new URL(location.href);
      const url = new URL(String(rawUrl || ""), base.href);
      if (url.origin !== base.origin) {
        return "";
      }
      if (!url.pathname.endsWith("/misc.php")) {
        return "";
      }
      if (!/[?&]mod=swfupload(?:&|$)/.test(url.search)) {
        return "";
      }
      return url.href;
    } catch (_) {
      return "";
    }
  };

  const readS1pReplyImagePasteUploadConfig = () => {
    if (s1pReplyImagePasteUploadConfigCache) {
      return s1pReplyImagePasteUploadConfigCache;
    }
    let fallbackConfig = null;
    try {
      const scripts = document.scripts || [];
      for (const script of scripts) {
        const text =
          typeof script?.textContent === "string" ? script.textContent : "";
        if (!text) continue;
        const parsed = parseS1pReplyImagePasteUploadConfig(text);
        if (!parsed) continue;
        const uploadUrl = resolveS1pReplyImagePasteUploadUrl(
          parsed.uploadUrl,
          location.href
        );
        if (!uploadUrl) continue;
        const config = {
          uploadUrl,
          uid: parsed.uid,
          hash: parsed.hash,
          maxSizeKb: parsed.maxSizeKb,
        };
        if (parsed.isFastpost) {
          s1pReplyImagePasteUploadConfigCache = config;
          return config;
        }
        fallbackConfig ||= config;
      }
    } catch (_) { }
    s1pReplyImagePasteUploadConfigCache = fallbackConfig;
    return fallbackConfig;
  };

  const deriveS1pReplyImagePasteExtension = (file) => {
    const mime = String(file?.type || "").toLowerCase();
    if (S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS[mime]) {
      return S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS[mime];
    }
    const name = String(file?.name || "");
    const match = name.match(/\.([a-z0-9]+)$/i);
    if (!match) return "";
    const extension = match[1].toLowerCase();
    return Object.values(S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS).includes(
      extension
    )
      ? extension
      : "";
  };

  const collectS1pReplyImagePasteFiles = (clipboardData) => {
    const files = [];
    try {
      for (const item of clipboardData?.items || []) {
        if (!item || item.kind !== "file") continue;
        const file =
          typeof item.getAsFile === "function" ? item.getAsFile() : null;
        if (!file) continue;
        const mime = String(file.type || "").toLowerCase();
        const extension = deriveS1pReplyImagePasteExtension(file);
        if (!mime.startsWith("image/") && !extension) continue;
        files.push({ file, extension });
      }
    } catch (_) { }
    return files;
  };

  const findS1pReplyImagePasteTextarea = (target) => {
    try {
      const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
      if (!popup || !target || typeof target.closest !== "function") {
        return null;
      }
      if (!popup.contains(target)) return null;
      const textarea = target.closest("textarea");
      if (!textarea || textarea.id !== S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID) {
        return null;
      }
      return popup.contains(textarea) ? textarea : null;
    } catch (_) {
      return null;
    }
  };

  const isS1pReplyImagePasteTargetAlive = (textarea) => {
    try {
      if (!textarea || textarea.isConnected !== true) return false;
      if (
        typeof textarea.getClientRects === "function" &&
        textarea.getClientRects().length === 0
      ) {
        return false;
      }
      const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
      if (!popup || !popup.contains(textarea)) return false;
      const form =
        textarea.form || document.getElementById(S1P_REPLY_IMAGE_PASTE_FORM_ID);
      if (!form || !form.contains(textarea)) return false;
      if (
        typeof form.getClientRects === "function" &&
        form.getClientRects().length === 0
      ) {
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  };

  // 快速回复框本身是论坛原生上传器的“主场”，正常大小的图片不抢；这里只负责
  // 识别它，交给 handleS1pReplyImagePasteEvent 判断是否需要接管。
  const findS1pQuickReplyImagePasteTextarea = (target) => {
    try {
      if (!target || typeof target.closest !== "function") {
        return null;
      }
      const textarea = target.closest("textarea");
      if (!textarea || textarea.id !== S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID) {
        return null;
      }
      const form =
        textarea.form ||
        document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
      if (!form || typeof form.contains !== "function") return null;
      return form.contains(textarea) ? textarea : null;
    } catch (_) {
      return null;
    }
  };

  const isS1pQuickReplyImagePasteTargetAlive = (textarea) => {
    try {
      if (!textarea || textarea.isConnected !== true) return false;
      if (
        typeof textarea.getClientRects === "function" &&
        textarea.getClientRects().length === 0
      ) {
        return false;
      }
      const form =
        textarea.form ||
        document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
      if (!form || typeof form.contains !== "function") return false;
      if (!form.contains(textarea)) return false;
      if (
        typeof form.getClientRects === "function" &&
        form.getClientRects().length === 0
      ) {
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  };

  const insertS1pReplyImagePasteTag = (textarea, aid, range) => {
    const tag = `[attachimg]${aid}[/attachimg]`;
    if (!textarea || typeof textarea.value !== "string") {
      return "";
    }
    const value = textarea.value;
    const fallbackStart = Number.isFinite(textarea.selectionStart)
      ? textarea.selectionStart
      : value.length;
    const fallbackEnd = Number.isFinite(textarea.selectionEnd)
      ? textarea.selectionEnd
      : fallbackStart;
    let start = Number.isFinite(range?.start) ? range.start : fallbackStart;
    let end = Number.isFinite(range?.end) ? range.end : fallbackEnd;
    start = Math.max(0, Math.min(start, value.length));
    end = Math.max(start, Math.min(end, value.length));
    if (typeof textarea.setRangeText === "function") {
      textarea.setRangeText(tag, start, end, "end");
    } else {
      textarea.value = value.slice(0, start) + tag + value.slice(end);
      const nextPosition = start + tag.length;
      try {
        textarea.setSelectionRange?.(nextPosition, nextPosition);
      } catch (_) { }
    }
    try {
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    } catch (_) { }
    return tag;
  };

  const ensureS1pReplyImagePasteAttachFields = (form, aid, doc = document) => {
    if (!form || !(aid > 0)) return false;
    let changed = false;
    for (const key of S1P_REPLY_IMAGE_PASTE_ATTACH_FIELD_KEYS) {
      const name = `attachnew[${aid}][${key}]`;
      let existing = null;
      try {
        existing = form.querySelector(`input[name="${name}"]`);
      } catch (_) { }
      if (existing) continue;
      const input = doc.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = "";
      input.setAttribute("data-s1p-reply-paste-attachnew", String(aid));
      try {
        form.appendChild(input);
        changed = true;
      } catch (_) { }
    }
    return changed;
  };

  const buildS1pReplyImagePasteUploadFields = (config, extension) => ({
    uid: config.uid,
    hash: config.hash,
    // 与快速回复附件上传器保持一致：不传 type=image，让附件按“附件”归档
    // （isimage=-1），这样编辑页的附件列表与附件管理行为才和普通附件一致。
    filetype: extension,
  });

  const describeS1pReplyImagePasteUploadFailure = (statusText, httpStatus) => {
    const code = Number.parseInt(String(statusText || "").trim(), 10);
    if (Number.isFinite(code) && code < 0) {
      if (code === -1) return "内部服务器错误";
      const statusCode = Math.abs(code);
      return (
        S1P_REPLY_IMAGE_PASTE_UPLOAD_STATUS_MESSAGES[statusCode] ||
        `上传失败（错误码 ${statusCode}）`
      );
    }
    if (httpStatus && httpStatus !== 200) {
      return `上传请求失败（HTTP ${httpStatus}）`;
    }
    return "图片上传失败，请稍后重试";
  };

  const showS1pReplyImagePasteMessage = (message, isSuccess) => {
    try {
      if (typeof showMessage === "function") {
        showMessage(message, isSuccess);
      }
    } catch (_) { }
  };

  const S1P_REPLY_IMAGE_PASTE_DEFAULT_MAX_SIZE_KB = 2048;
  const S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_WIDTH = 2600;
  const S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_HEIGHT = 8000;

  const getS1pReplyImagePasteMaxSizeBytes = (config) =>
    (config?.maxSizeKb > 0
      ? config.maxSizeKb
      : S1P_REPLY_IMAGE_PASTE_DEFAULT_MAX_SIZE_KB) * 1024;

  const needsS1pReplyImagePasteCompression = (file, config) =>
    Boolean(file && file.size > getS1pReplyImagePasteMaxSizeBytes(config));

  const compressS1pReplyImagePasteFile = async (file, maxBytes) => {
    try {
      if (typeof createImageBitmap !== "function") return null;
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(
        1,
        S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_WIDTH / bitmap.width,
        S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_HEIGHT / bitmap.height
      );
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        bitmap.close?.();
        return null;
      }
      context.drawImage(bitmap, 0, 0, width, height);
      bitmap.close?.();
      for (const quality of [0.85, 0.7, 0.55, 0.4]) {
        const blob = await new Promise((resolve) => {
          canvas.toBlob(resolve, "image/jpeg", quality);
        });
        if (blob && blob.size <= maxBytes) {
          return new File(
            [blob],
            `s1p-paste-${Date.now()}.jpg`,
            { type: "image/jpeg" }
          );
        }
      }
    } catch (_) { }
    return null;
  };

  const prepareS1pReplyImagePasteUpload = async (file, extension, config) => {
    if (!needsS1pReplyImagePasteCompression(file, config)) {
      return { file, extension };
    }
    const compressed = await compressS1pReplyImagePasteFile(
      file,
      getS1pReplyImagePasteMaxSizeBytes(config)
    );
    return compressed ? { file: compressed, extension: "jpg" } : null;
  };

  const uploadS1pReplyImagePasteFile = async (config, file, extension) => {
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller
      ? window.setTimeout(
        () => controller.abort(),
        S1P_REPLY_IMAGE_PASTE_UPLOAD_TIMEOUT_MS
      )
      : 0;
    try {
      const formData = new FormData();
      const fields = buildS1pReplyImagePasteUploadFields(config, extension);
      Object.entries(fields).forEach(([name, value]) => {
        formData.append(name, value);
      });
      formData.append(
        "Filedata",
        file,
        `s1p-paste-${Date.now()}.${extension}`
      );
      const response = await fetch(config.uploadUrl, {
        method: "POST",
        body: formData,
        credentials: "same-origin",
        signal: controller?.signal,
      });
      const text = (await response.text()).trim();
      const aid = /^\d+$/.test(text) ? Number.parseInt(text, 10) : NaN;
      if (response.ok && Number.isFinite(aid) && aid > 0) {
        return aid;
      }
      const error = new Error(
        describeS1pReplyImagePasteUploadFailure(text, response.status)
      );
      error.s1pUploadStatusText = text.slice(0, 200);
      error.s1pUploadHttpStatus = response.status;
      throw error;
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error("图片上传超时，请检查网络后重试");
      }
      throw error;
    } finally {
      if (timer) {
        window.clearTimeout(timer);
      }
    }
  };

  // 弹窗回复与快速回复框共用“把附件代码插入光标处 + 补 attachnew 字段”的落点逻辑，
  // 区别只在存活判断和附件回收 scope（两个输入区可能同时存在，不能互相回收）。
  const insertS1pImagePasteTagJob = (job, aid, scope) => {
    const activeRange =
      document.activeElement === job.textarea
        ? {
          start: job.textarea.selectionStart,
          end: job.textarea.selectionEnd,
        }
        : job.caret;
    insertS1pReplyImagePasteTag(job.textarea, aid, activeRange);
    if (job.caret && Number.isFinite(job.textarea.selectionStart)) {
      job.caret.start = job.caret.end = job.textarea.selectionStart;
    }
    ensureS1pReplyImagePasteAttachFields(job.textarea.form, aid);
    markS1pPasteAttachOwnedAid(aid, scope);
    return true;
  };

  const insertS1pReplyImagePasteJob = (job, aid) => {
    if (!isS1pReplyImagePasteTargetAlive(job.textarea)) return false;
    return insertS1pImagePasteTagJob(
      job,
      aid,
      S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP
    );
  };

  const insertS1pQuickReplyImagePasteJob = (job, aid) => {
    if (!isS1pQuickReplyImagePasteTargetAlive(job.textarea)) return false;
    return insertS1pImagePasteTagJob(
      job,
      aid,
      S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY
    );
  };

  const runS1pImagePasteUploadJob = async (
    job,
    { module, isAlive, insert }
  ) => {
    try {
      if (!isAlive(job)) {
        s1pRecordDiagnosticEvent(`${module}.discarded`, {
          module: "reply-image-paste",
          status: "skipped",
          message: "图片粘贴目标已关闭，丢弃上传结果",
        });
        return;
      }
      const uploadConfig = readS1pReplyImagePasteUploadConfig();
      if (!uploadConfig) return;
      if (!job.extension) {
        showS1pReplyImagePasteMessage("不支持的图片格式，无法上传", false);
        return;
      }
      const prepared = await prepareS1pReplyImagePasteUpload(
        job.file,
        job.extension,
        uploadConfig
      );
      if (!prepared) {
        showS1pReplyImagePasteMessage(
          `图片超过 ${Math.round(getS1pReplyImagePasteMaxSizeBytes(uploadConfig) / 1024)} KB，压缩失败，请先压缩图片`,
          false
        );
        return;
      }
      const aid = await uploadS1pReplyImagePasteFile(
        uploadConfig,
        prepared.file,
        prepared.extension
      );
      if (!(await insert(job, aid))) {
        s1pRecordDiagnosticEvent(`${module}.discarded`, {
          module: "reply-image-paste",
          status: "skipped",
          message: "图片粘贴目标已关闭，丢弃上传结果",
          details: { aid },
        });
        return;
      }
      s1pRecordDiagnosticEvent(`${module}.inserted`, {
        module: "reply-image-paste",
        status: "success",
        message: "图片已上传并插入附件代码",
        details: { aid },
      });
    } catch (error) {
      s1pRecordDiagnosticEvent(`${module}.upload_failed`, {
        module: "reply-image-paste",
        level: "warn",
        status: "failure",
        message: "图片上传失败",
        details: {
          error,
          uploadStatus: error?.s1pUploadStatusText,
          httpStatus: error?.s1pUploadHttpStatus,
        },
      });
      if (isAlive(job)) {
        showS1pReplyImagePasteMessage(
          `图片上传失败：${error?.message || "请稍后重试"}`,
          false
        );
      }
    }
  };

  // 队列状态（入队 / 开始上传 / 结束）变化时刷新“图片上传中”提示。
  // 渲染函数在队列实例创建之后才定义，这里只做转发，避免初始化顺序耦合。
  let s1pImagePasteQueueActivityListener = null;
  const notifyS1pImagePasteQueueActivity = () => {
    try {
      s1pImagePasteQueueActivityListener?.();
    } catch (_) { }
  };

  const createS1pImagePasteQueue = (options) => {
    let uploading = false;
    let activeJob = null;
    const jobs = [];
    const isJobAlive = (job) => {
      try {
        return options.isAlive(job) !== false;
      } catch (_) {
        return false;
      }
    };
    // 目标（弹窗 / 编辑器）已经关闭的任务不该再计入“上传中”：
    // 否则关掉弹窗后重新打开，新回复会在旧任务结束前一直被拦下。
    const countLiveJobs = () => {
      let pending = 0;
      if (uploading && activeJob && isJobAlive(activeJob)) {
        pending += 1;
      }
      for (const job of jobs) {
        if (isJobAlive(job)) pending += 1;
      }
      return pending;
    };
    const process = async () => {
      if (uploading) return;
      const job = jobs.shift();
      if (!job) return;
      uploading = true;
      activeJob = job;
      notifyS1pImagePasteQueueActivity();
      try {
        await runS1pImagePasteUploadJob(job, options);
      } finally {
        uploading = false;
        activeJob = null;
        notifyS1pImagePasteQueueActivity();
        if (jobs.length > 0) void process();
      }
    };
    return Object.freeze({
      enqueue(job) {
        jobs.push(job);
        notifyS1pImagePasteQueueActivity();
        void process();
      },
      hasPending: () => countLiveJobs() > 0,
      pending: countLiveJobs,
      size: () => jobs.length,
    });
  };

  const s1pReplyImagePasteUploadQueue = createS1pImagePasteQueue({
    module: "reply_image_paste",
    isAlive: (item) => isS1pReplyImagePasteTargetAlive(item.textarea),
    insert: insertS1pReplyImagePasteJob,
  });

  const s1pQuickReplyImagePasteUploadQueue = createS1pImagePasteQueue({
    module: "quick_reply_image_paste",
    isAlive: (item) => isS1pQuickReplyImagePasteTargetAlive(item.textarea),
    insert: insertS1pQuickReplyImagePasteJob,
  });

  // 只有“粘贴里至少有一张超过论坛限制”时才接管快速回复框：
  // 未超限的图片继续走论坛原生上传器，保持原有上传列表、进度与附件行为。
  // 限制值未知（maxSizeKb<=0）时不接管，避免用默认 2048 KB 误判论坛的真实限制。
  const shouldS1pQuickReplyImagePasteTakeOver = (files, config) =>
    Boolean(config) &&
    Number(config.maxSizeKb) > 0 &&
    Array.isArray(files) &&
    files.some((entry) =>
      needsS1pReplyImagePasteCompression(entry?.file, config)
    );


  const collectS1pReplyImagePasteReferencedAidsFromText = (value) => {
    const referenced = new Set();
    for (const match of String(value || "").matchAll(
      /\[attachimg\](\d+)\[\/attachimg\]/g
    )) {
      referenced.add(match[1]);
    }
    return referenced;
  };

  const reconcileS1pMarkedAttachFields = (form, referencedAids) => {
    try {
      if (!form || !referencedAids) return;
      form
        .querySelectorAll("input[data-s1p-reply-paste-attachnew]")
        .forEach((input) => {
          const aid = input.getAttribute("data-s1p-reply-paste-attachnew");
          if (aid && !referencedAids.has(aid)) {
            input.remove();
          }
        });
    } catch (_) { }
  };

  const reconcileS1pReplyPopupAttachFields = () => {
    const form = document.querySelector("#fwin_content_reply #postform");
    const textarea = document.querySelector(
      "#fwin_content_reply #postmessage"
    );
    if (!form || !textarea) return;
    reconcileS1pMarkedAttachFields(
      form,
      collectS1pReplyImagePasteReferencedAidsFromText(textarea.value)
    );
  };

  const reconcileS1pQuickReplyAttachFields = () => {
    const textarea = document.getElementById(
      S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID
    );
    if (!textarea) return;
    const form =
      textarea.form ||
      document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
    if (!form) return;
    reconcileS1pMarkedAttachFields(
      form,
      collectS1pReplyImagePasteReferencedAidsFromText(textarea.value)
    );
  };

  const hasS1pImagePasteUploadsInFlight = () =>
    s1pReplyImagePasteUploadQueue.hasPending() ||
    s1pQuickReplyImagePasteUploadQueue.hasPending() ||
    s1pAdvancedEditorPasteUploadQueue.hasPending();

  // 提交拦截只看当前输入区：弹窗在传图不应阻止快速回复框提交（反之亦然）。
  const hasS1pImagePasteUploadsInFlightForScope = (scope) => {
    if (scope === S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY) {
      return s1pQuickReplyImagePasteUploadQueue.hasPending();
    }
    if (scope === S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP) {
      return s1pReplyImagePasteUploadQueue.hasPending();
    }
    if (scope === S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR) {
      return s1pAdvancedEditorPasteUploadQueue.hasPending();
    }
    return hasS1pImagePasteUploadsInFlight();
  };

  const handleS1pReplyPopupSubmitEvent = (event) => {
    const isClick = event.type === "click";
    if (
      isClick &&
      !event.target?.closest?.("#postsubmit, #fastpostsubmit")
    ) {
      return;
    }
    const form = isClick ? event.target?.closest?.("form") : event.target;
    if (!form) return;
    const isQuickReplyForm = form.id === S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID;
    if (!isQuickReplyForm && form.id !== S1P_REPLY_IMAGE_PASTE_FORM_ID) return;
    const submitScope = isQuickReplyForm
      ? S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY
      : S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP;
    if (hasS1pImagePasteUploadsInFlightForScope(submitScope)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
      return;
    }
    if (isQuickReplyForm) {
      reconcileS1pQuickReplyAttachFields();
    } else {
      reconcileS1pReplyPopupAttachFields();
    }
    settleS1pPasteAttachments(submitScope);
  };

  const handleS1pQuickReplyImagePasteEvent = (event, textarea) => {
    const files = collectS1pReplyImagePasteFiles(event.clipboardData);
    if (files.length === 0) return false;
    const uploadConfig = readS1pReplyImagePasteUploadConfig();
    if (!uploadConfig) return false;
    if (!shouldS1pQuickReplyImagePasteTakeOver(files, uploadConfig)) {
      // 正常大小的图片继续交给论坛原生上传器（#fastpostmessage 的原有流程）。
      return false;
    }
    const caret = {
      start: textarea.selectionStart,
      end: textarea.selectionEnd,
    };
    event.preventDefault();
    event.stopImmediatePropagation();
    for (const entry of files) {
      if (
        s1pQuickReplyImagePasteUploadQueue.size() >=
        S1P_REPLY_IMAGE_PASTE_MAX_QUEUE
      ) {
        showS1pReplyImagePasteMessage("图片上传排队已满，请稍后再试", false);
        break;
      }
      s1pQuickReplyImagePasteUploadQueue.enqueue({
        file: entry.file,
        extension: entry.extension,
        textarea,
        caret,
      });
    }
    return true;
  };

  const handleS1pReplyImagePasteEvent = (event) => {
    try {
      if (!event || event.defaultPrevented) return;
      const textarea = findS1pReplyImagePasteTextarea(event.target);
      if (textarea) {
        const files = collectS1pReplyImagePasteFiles(event.clipboardData);
        if (files.length === 0) return;
        if (!readS1pReplyImagePasteUploadConfig()) return;
        const caret = {
          start: textarea.selectionStart,
          end: textarea.selectionEnd,
        };
        event.preventDefault();
        event.stopImmediatePropagation();
        for (const entry of files) {
          if (
            s1pReplyImagePasteUploadQueue.size() >=
            S1P_REPLY_IMAGE_PASTE_MAX_QUEUE
          ) {
            showS1pReplyImagePasteMessage(
              "图片上传排队已满，请稍后再试",
              false
            );
            break;
          }
          s1pReplyImagePasteUploadQueue.enqueue({
            file: entry.file,
            extension: entry.extension,
            textarea,
            caret,
          });
        }
        return;
      }
      const quickReplyTextarea = findS1pQuickReplyImagePasteTextarea(
        event.target
      );
      if (!quickReplyTextarea) return;
      handleS1pQuickReplyImagePasteEvent(event, quickReplyTextarea);
    } catch (error) {
      s1pRecordDiagnosticEvent("reply_image_paste.event_failed", {
        module: "reply-image-paste",
        level: "warn",
        status: "failure",
        message: "处理图片粘贴事件失败",
        details: { error },
      });
    }
  };

  const initializeReplyPopupImagePaste = () => {
    if (s1pReplyImagePasteInitialized) {
      return false;
    }
    initializeS1pPasteAttachRecycle();
    try {
      document.addEventListener("paste", handleS1pReplyImagePasteEvent, {
        capture: true,
        passive: false,
      });
      document.addEventListener(
        "click",
        handleS1pReplyPopupSubmitEvent,
        true
      );
      document.addEventListener(
        "submit",
        handleS1pReplyPopupSubmitEvent,
        true
      );
      document.addEventListener("keydown", (event) => {
        if (!isS1pPasteSubmitShortcutEvent(event)) return;
        // 只在弹窗输入区 / 快速回复框内视为“发帖快捷键”，避免其他输入框误结算附件。
        const popupTextarea = findS1pReplyImagePasteTextarea(event.target);
        const quickReplyTextarea = popupTextarea
          ? null
          : findS1pQuickReplyImagePasteTextarea(event.target);
        if (!popupTextarea && !quickReplyTextarea) return;
        // 上传中的图片还没插入编辑器；键盘提交（快速回复走 seditor_ctlent →
        // fastpostvalidate → form.submit()，不触发 submit 事件）必须先在按键阶段拦下，
        // 也避免在未提交时就把附件结算掉。
        const keydownScope = popupTextarea
          ? S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP
          : S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY;
        if (hasS1pImagePasteUploadsInFlightForScope(keydownScope)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
          return;
        }
        if (popupTextarea) {
          reconcileS1pReplyPopupAttachFields();
        } else {
          reconcileS1pQuickReplyAttachFields();
        }
        settleS1pPasteAttachments(keydownScope);
      }, true);
      s1pReplyImagePasteInitialized = true;
      s1pRecordDiagnosticEvent("reply_image_paste.initialized", {
        module: "reply-image-paste",
        status: "success",
        message: "回复弹窗与快速回复框图片粘贴兼容补丁已启用",
      });
      return true;
    } catch (error) {
      s1pRecordDiagnosticEvent("reply_image_paste.init_failed", {
        module: "reply-image-paste",
        level: "warn",
        status: "failure",
        message: "启用回复弹窗与快速回复框图片粘贴兼容补丁失败",
        details: { error },
      });
      return false;
    }
  };

  /*__S1P_TEST_HOOK_15__*/

  // --- 高级编辑器剪贴板图片上传兼容补丁 ---
  // 高级模式（post.htm）默认没有图片上传控件，浏览器会把截图直接以 data:image
  // 插入 WYSIWYG iframe；这里改为走论坛附件上传，并把内联图片写入编辑器。
  const S1P_ADVANCED_EDITOR_FORM_ID = "postform";
  const S1P_ADVANCED_EDITOR_IFRAME_ID = "e_iframe";
  const S1P_ADVANCED_EDITOR_TEXTAREA_ID = "e_textarea";
  const S1P_ADVANCED_EDITOR_BIND_RETRY_DELAYS = Object.freeze([0, 300, 1000, 2500]);
  // 预览地址请求必须有上限：它挂在队列的 insert 步骤里，挂起会一直占着“上传中”
  // 状态并拦住提交；超时后回退到本地 blob 预览即可。
  const S1P_ADVANCED_EDITOR_PREVIEW_TIMEOUT_MS = 8000;

  let s1pAdvancedEditorPasteInitialized = false;
  let s1pAdvancedEditorPasteInitTimer = 0;
  let s1pAdvancedEditorPasteInitAttempts = 0;
  const s1pAdvancedEditorPasteBoundDocuments = new WeakSet();
  const s1pAdvancedEditorBlobUrls = new Set();

  const getS1pAdvancedEditorForm = () =>
    document.getElementById(S1P_ADVANCED_EDITOR_FORM_ID);

  const getS1pAdvancedEditorIframe = () =>
    document.getElementById(S1P_ADVANCED_EDITOR_IFRAME_ID);

  const findS1pAdvancedEditorPasteTarget = (target) => {
    const form = getS1pAdvancedEditorForm();
    if (!form || !target) return null;
    if (target.ownerDocument === document) {
      const textarea = target.closest?.("textarea");
      return textarea &&
        textarea.id === S1P_ADVANCED_EDITOR_TEXTAREA_ID &&
        form.contains(textarea)
        ? form
        : null;
    }
    const iframe = getS1pAdvancedEditorIframe();
    return iframe &&
      iframe.contentDocument &&
      target.ownerDocument === iframe.contentDocument
      ? form
      : null;
  };

  const isS1pAdvancedEditorFormAlive = () => {
    try {
      const form = getS1pAdvancedEditorForm();
      return Boolean(form && form.isConnected === true);
    } catch (_) {
      return false;
    }
  };

  const isS1pAdvancedEditorTextMode = () => {
    try {
      const textarea = document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID);
      return Boolean(textarea) && getComputedStyle(textarea).display !== "none";
    } catch (_) {
      return false;
    }
  };

  const getS1pAdvancedEditorFid = (form) => {
    try {
      const hidden = form?.querySelector?.('input[name="fid"]');
      if (hidden?.value) return hidden.value;
      return new URL(location.href).searchParams.get("fid") || "";
    } catch (_) {
      return "";
    }
  };

  const extractS1pAdvancedEditorPreviewSrc = (html, aid) => {
    const text = String(html || "");
    const patterns = [
      new RegExp(`src="([^"]+)"[^>]*id="image_${aid}"`, "i"),
      new RegExp(`id="image_${aid}"[^>]*src="([^"]+)"`, "i"),
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match?.[1]) {
        return match[1].replace(/&amp;/g, "&");
      }
    }
    return "";
  };

  const resolveS1pAdvancedEditorPreviewSrc = async (aid, form) => {
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller
      ? window.setTimeout(
        () => controller.abort(),
        S1P_ADVANCED_EDITOR_PREVIEW_TIMEOUT_MS
      )
      : 0;
    try {
      const fid = getS1pAdvancedEditorFid(form);
      const url =
        `forum.php?mod=ajax&action=attachlist&aids=${aid}` +
        (fid ? `&fid=${encodeURIComponent(fid)}` : "");
      const response = await fetch(url, {
        credentials: "same-origin",
        signal: controller?.signal,
      });
      const html = await response.text();
      const src = extractS1pAdvancedEditorPreviewSrc(html, aid);
      return src ? new URL(src, location.href).href : "";
    } catch (_) {
      return "";
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  };

  const resolveS1pAdvancedEditorImageSrc = async (aid, file, form) => {
    let src = await resolveS1pAdvancedEditorPreviewSrc(aid, form);
    if (!src) {
      try {
        src = URL.createObjectURL(file);
        s1pAdvancedEditorBlobUrls.add(src);
      } catch (_) {
        src = "";
      }
    }
    return src;
  };

  const ensureS1pAdvancedEditorImagePreviewElement = (form, aid, src) => {
    try {
      if (!form || !(aid > 0)) return;
      if (document.getElementById(`image_${aid}`)) return;
      let store = document.getElementById("s1p-advanced-image-store");
      if (!store) {
        store = document.createElement("div");
        store.id = "s1p-advanced-image-store";
        store.style.display = "none";
        form.appendChild(store);
      }
      const preview = document.createElement("img");
      preview.id = `image_${aid}`;
      if (src) preview.setAttribute("src", src);
      preview.setAttribute("cwidth", "300");
      store.appendChild(preview);
    } catch (_) { }
  };

  const insertS1pAdvancedEditorIframeImage = (targetInfo, aid, src) => {
    const iframe = targetInfo.iframe;
    const doc = iframe?.contentDocument;
    if (!doc?.body) return false;
    const image = doc.createElement("img");
    if (src) image.setAttribute("src", src);
    image.setAttribute("border", "0");
    image.setAttribute("aid", `attachimg_${aid}`);
    image.setAttribute("alt", "");
    image.style.maxWidth = "100%";
    try {
      doc.body.focus();
    } catch (_) { }
    const selection = doc.getSelection?.();
    let range =
      selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    if (!range || !doc.body.contains(range.commonAncestorContainer)) {
      range = doc.createRange();
      range.selectNodeContents(doc.body);
      range.collapse(false);
    }
    range.deleteContents();
    range.insertNode(image);
    const lineBreak = doc.createElement("br");
    image.parentNode?.insertBefore(lineBreak, image.nextSibling);
    range.setStartAfter(lineBreak);
    range.collapse(true);
    selection?.removeAllRanges?.();
    selection?.addRange?.(range);
    try {
      const view = doc.defaultView;
      doc.body.dispatchEvent(new view.Event("input", { bubbles: true }));
    } catch (_) { }
    return true;
  };

  const insertS1pAdvancedEditorPasteResult = async (job, aid) => {
    if (!isS1pAdvancedEditorFormAlive()) return false;
    const form = getS1pAdvancedEditorForm();
    const src = await resolveS1pAdvancedEditorImageSrc(aid, job.file, form);
    ensureS1pAdvancedEditorImagePreviewElement(form, aid, src);
    if (isS1pAdvancedEditorTextMode()) {
      const textarea = document.getElementById(
        S1P_ADVANCED_EDITOR_TEXTAREA_ID
      );
      if (!textarea || !form.contains(textarea)) return false;
      insertS1pReplyImagePasteTag(textarea, aid, job.caret);
      if (job.caret && Number.isFinite(textarea.selectionStart)) {
        job.caret.start = job.caret.end = textarea.selectionStart;
      }
    } else {
      const iframe = getS1pAdvancedEditorIframe();
      if (!iframe?.contentDocument?.body) return false;
      if (!insertS1pAdvancedEditorIframeImage({ iframe, form }, aid, src)) {
        return false;
      }
    }
    ensureS1pReplyImagePasteAttachFields(form, aid);
    markS1pPasteAttachOwnedAid(aid, S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR);
    return true;
  };

  const s1pAdvancedEditorPasteUploadQueue = createS1pImagePasteQueue({
    module: "advanced_editor_image_paste",
    isAlive: () => isS1pAdvancedEditorFormAlive(),
    insert: insertS1pAdvancedEditorPasteResult,
  });

  // --- 图片上传中的 Loading 提示 ---
  // 慢网络下粘贴截图后的上传可能持续十几秒，期间编辑器没有任何变化，
  // 容易被误判为上传失败而重复粘贴；队列有任务时显示一个轻量提示。
  const S1P_IMAGE_PASTE_LOADING_ID = "s1p-image-paste-loading";
  let s1pImagePasteLoadingElement = null;
  let s1pImagePasteLoadingTextElement = null;

  const getS1pImagePastePendingCount = () =>
    (s1pReplyImagePasteUploadQueue.pending?.() || 0) +
    (s1pQuickReplyImagePasteUploadQueue.pending?.() || 0) +
    (s1pAdvancedEditorPasteUploadQueue.pending?.() || 0);

  const resolveS1pImagePasteLoadingState = (pendingCount) => {
    const pending = Math.max(0, Math.floor(Number(pendingCount) || 0));
    if (pending <= 0) {
      return { visible: false, text: "" };
    }
    return {
      visible: true,
      text:
        pending > 1
          ? `${S1P_IMAGE_PASTE_UPLOADING_TEXT}（${pending} 张）`
          : S1P_IMAGE_PASTE_UPLOADING_TEXT,
    };
  };

  const ensureS1pImagePasteLoadingElement = () => {
    if (
      s1pImagePasteLoadingElement &&
      s1pImagePasteLoadingElement.isConnected !== false
    ) {
      return s1pImagePasteLoadingElement;
    }
    const loading = document.createElement("div");
    loading.id = S1P_IMAGE_PASTE_LOADING_ID;
    loading.className = "s1p-image-paste-loading";
    loading.setAttribute("role", "status");
    loading.setAttribute("aria-live", "polite");
    const spinner = document.createElement("span");
    spinner.className = "s1p-image-paste-loading-spinner";
    spinner.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.className = "s1p-image-paste-loading-text";
    loading.appendChild(spinner);
    loading.appendChild(text);
    getGlobalToastRoot().appendChild(loading);
    s1pImagePasteLoadingElement = loading;
    s1pImagePasteLoadingTextElement = text;
    return loading;
  };

  const renderS1pImagePasteLoading = (pendingCount) => {
    try {
      const state = resolveS1pImagePasteLoadingState(pendingCount);
      const loading = state.visible
        ? ensureS1pImagePasteLoadingElement()
        : s1pImagePasteLoadingElement;
      if (!loading) return;
      if (s1pImagePasteLoadingTextElement) {
        s1pImagePasteLoadingTextElement.textContent = state.text;
      }
      if (state.visible) {
        loading.removeAttribute("aria-hidden");
        loading.classList?.add?.("visible");
      } else {
        // 隐藏时清空 live region 内容并退出无障碍树，避免读屏继续读到“上传中”。
        loading.setAttribute("aria-hidden", "true");
        loading.classList?.remove?.("visible");
      }
    } catch (_) { }
  };

  // --- 上传中拦截论坛编辑器的提交快捷键 ---
  // Discuz 编辑器把 keydown 绑在 WYSIWYG iframe 自己的 window 上（Chrome 在它的
  // UA 判断里会走 firefox 分支），快捷键提交不会经过父文档的 keydown/submit 事件；
  // 上传期间临时包一层页面全局 ctlent()，只拦 Ctrl+Enter / Alt+S 两个提交组合。
  let s1pPasteSubmitShortcutGuard = null;

  const getS1pPageGlobalScope = () => {
    try {
      if (typeof unsafeWindow !== "undefined" && unsafeWindow) {
        return unsafeWindow;
      }
    } catch (_) { }
    try {
      const pageWindow = typeof window !== "undefined" ? window : null;
      if (pageWindow?.wrappedJSObject) {
        return pageWindow.wrappedJSObject;
      }
      return pageWindow;
    } catch (_) {
      return null;
    }
  };

  const isS1pPasteSubmitShortcutEvent = (event) => {
    if (!event) return false;
    const keyCode = Number(event.keyCode) || 0;
    const key = String(event.key || "");
    const code = String(event.code || "");
    const isEnter =
      keyCode === 13 ||
      key === "Enter" ||
      key === "\r" ||
      code === "Enter" ||
      code === "NumpadEnter";
    const isSKey =
      keyCode === 83 || code === "KeyS" || key.toLowerCase() === "s";
    return Boolean((event.ctrlKey && isEnter) || (event.altKey && isSKey));
  };

  const installS1pPasteSubmitShortcutGuard = () => {
    if (s1pPasteSubmitShortcutGuard) return true;
    const pageScope = getS1pPageGlobalScope();
    const originalCtlent = pageScope?.ctlent;
    if (typeof originalCtlent !== "function") return false;
    const guardedCtlent = function (event) {
      if (
        hasS1pImagePasteUploadsInFlight() &&
        isS1pPasteSubmitShortcutEvent(event)
      ) {
        try {
          event.preventDefault?.();
        } catch (_) { }
        showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
        return;
      }
      return originalCtlent.apply(this, arguments);
    };
    try {
      pageScope.ctlent = guardedCtlent;
    } catch (_) {
      return false;
    }
    s1pPasteSubmitShortcutGuard = { pageScope, originalCtlent, guardedCtlent };
    return true;
  };

  const uninstallS1pPasteSubmitShortcutGuard = () => {
    const guard = s1pPasteSubmitShortcutGuard;
    if (!guard) return false;
    s1pPasteSubmitShortcutGuard = null;
    try {
      guard.pageScope.ctlent = guard.originalCtlent;
    } catch (_) { }
    return true;
  };

  const syncS1pPasteSubmitShortcutGuard = (pendingCount) => {
    const pending = Math.max(0, Math.floor(Number(pendingCount) || 0));
    if (pending > 0) {
      installS1pPasteSubmitShortcutGuard();
      return;
    }
    uninstallS1pPasteSubmitShortcutGuard();
  };

  const refreshS1pImagePasteLoading = () => {
    const pending = getS1pImagePastePendingCount();
    renderS1pImagePasteLoading(pending);
    syncS1pPasteSubmitShortcutGuard(pending);
  };

  s1pImagePasteQueueActivityListener = refreshS1pImagePasteLoading;


  const handleS1pAdvancedEditorPasteEvent = (event) => {
    try {
      if (!event || event.defaultPrevented) return;
      if (!findS1pAdvancedEditorPasteTarget(event.target)) return;
      const files = collectS1pReplyImagePasteFiles(event.clipboardData);
      if (files.length === 0) return;
      if (!readS1pReplyImagePasteUploadConfig()) return;
      const caret = isS1pAdvancedEditorTextMode()
        ? {
          start: document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID)
            ?.selectionStart,
          end: document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID)
            ?.selectionEnd,
        }
        : null;
      event.preventDefault();
      event.stopImmediatePropagation();
      for (const entry of files) {
        if (
          s1pAdvancedEditorPasteUploadQueue.size() >=
          S1P_REPLY_IMAGE_PASTE_MAX_QUEUE
        ) {
          showS1pReplyImagePasteMessage("图片上传排队已满，请稍后再试", false);
          break;
        }
        s1pAdvancedEditorPasteUploadQueue.enqueue({
          file: entry.file,
          extension: entry.extension,
          caret,
        });
      }
    } catch (error) {
      s1pRecordDiagnosticEvent("advanced_editor_image_paste.event_failed", {
        module: "reply-image-paste",
        level: "warn",
        status: "failure",
        message: "处理高级编辑器粘贴事件失败",
        details: { error },
      });
    }
  };

  const collectS1pAdvancedEditorReferencedAids = () => {
    const textarea = document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID);
    if (isS1pAdvancedEditorTextMode()) {
      return collectS1pReplyImagePasteReferencedAidsFromText(textarea?.value);
    }
    const referenced = new Set();
    const doc = getS1pAdvancedEditorIframe()?.contentDocument;
    if (doc) {
      doc.querySelectorAll('img[aid^="attachimg_"]').forEach((image) => {
        const match = /attachimg_(\d+)/.exec(
          image.getAttribute("aid") || ""
        );
        if (match) referenced.add(match[1]);
      });
    }
    return referenced;
  };

  const reconcileS1pAdvancedEditorAttachFields = () => {
    try {
      const form = getS1pAdvancedEditorForm();
      if (!form) return;
      const referenced = collectS1pAdvancedEditorReferencedAids();
      reconcileS1pMarkedAttachFields(form, referenced);
      const store = document.getElementById("s1p-advanced-image-store");
      if (!store) return;
      store.querySelectorAll('img[id^="image_"]').forEach((image) => {
        const aid = image.id.slice("image_".length);
        if (referenced.has(aid)) return;
        const src = image.getAttribute("src") || "";
        if (src.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(src);
            s1pAdvancedEditorBlobUrls.delete(src);
          } catch (_) { }
        }
        image.remove();
      });
    } catch (_) { }
  };

  const bindS1pAdvancedEditorPasteDocument = (doc) => {
    if (!doc || typeof doc.addEventListener !== "function") return false;
    if (s1pAdvancedEditorPasteBoundDocuments.has(doc)) return false;
    s1pAdvancedEditorPasteBoundDocuments.add(doc);
    doc.addEventListener("paste", handleS1pAdvancedEditorPasteEvent, {
      capture: true,
      passive: false,
    });
    observeS1pPasteAttachEditorDocument(doc);
    return true;
  };

  const handleS1pAdvancedEditorSubmitEvent = (event) => {
    const form = getS1pAdvancedEditorForm();
    if (!form) return;
    if (event.type === "keydown") {
      const shortcut =
        (event.ctrlKey && event.key === "Enter") ||
        (event.altKey && String(event.key).toLowerCase() === "s");
      if (!shortcut || !form.contains(event.target)) return;
    } else if (event.type === "click") {
      if (
        !event.target?.closest?.("#postsubmit") ||
        !form.contains(event.target)
      ) {
        return;
      }
    } else if (event.target !== form) {
      return;
    }
    // 上传中的图片还没插入编辑器，此时提交会静默丢图；与回复弹窗保持一致先拦下。
    // 这里覆盖点击保存 / 原生 submit / 纯文本模式快捷键；富文本 iframe 内的
    // 快捷键由上传期间临时包装的页面 ctlent() 拦截（见上）。
    if (hasS1pImagePasteUploadsInFlight()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
      return;
    }
    reconcileS1pAdvancedEditorAttachFields();
    settleS1pPasteAttachments(S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR);
  };

  const initializeAdvancedEditorImagePaste = () => {
    if (s1pAdvancedEditorPasteInitialized) return false;
    const form = getS1pAdvancedEditorForm();
    const iframe = getS1pAdvancedEditorIframe();
    const textarea = document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID);
    if (!form || (!iframe && !textarea)) {
      if (IS_S1P_TEST_MODE) return false;
      if (!/(?:[?&])mod=post(?:&|$)/.test(location.search)) return false;
      if (
        s1pAdvancedEditorPasteInitTimer ||
        s1pAdvancedEditorPasteInitAttempts >= 20
      ) {
        return false;
      }
      s1pAdvancedEditorPasteInitAttempts += 1;
      s1pAdvancedEditorPasteInitTimer = window.setTimeout(() => {
        s1pAdvancedEditorPasteInitTimer = 0;
        initializeAdvancedEditorImagePaste();
      }, 250);
      return false;
    }
    if (s1pAdvancedEditorPasteInitTimer) {
      window.clearTimeout(s1pAdvancedEditorPasteInitTimer);
      s1pAdvancedEditorPasteInitTimer = 0;
    }
    s1pAdvancedEditorPasteInitialized = true;
    initializeS1pPasteAttachRecycle();
    document.addEventListener("paste", handleS1pAdvancedEditorPasteEvent, {
      capture: true,
      passive: false,
    });
    const bindIframe = () => {
      const currentIframe = getS1pAdvancedEditorIframe();
      if (currentIframe) {
        bindS1pAdvancedEditorPasteDocument(currentIframe.contentDocument);
      }
    };
    bindIframe();
    window.addEventListener("pagehide", () => {
      for (const src of s1pAdvancedEditorBlobUrls) {
        try {
          URL.revokeObjectURL(src);
        } catch (_) { }
      }
      s1pAdvancedEditorBlobUrls.clear();
    });
    document.addEventListener("load", (event) => {
      if (event.target?.id === S1P_ADVANCED_EDITOR_IFRAME_ID) {
        bindIframe();
      }
    }, true);
    ["click", "submit", "keydown"].forEach((type) => {
      document.addEventListener(
        type,
        handleS1pAdvancedEditorSubmitEvent,
        true
      );
    });
    S1P_ADVANCED_EDITOR_BIND_RETRY_DELAYS.forEach((delayMs) => {
      window.setTimeout(bindIframe, delayMs);
    });
    s1pRecordDiagnosticEvent("advanced_editor_image_paste.initialized", {
      module: "reply-image-paste",
      status: "success",
      message: "高级编辑器图片粘贴兼容补丁已启用",
    });
    return true;
  };

  // --- 粘贴附件回收 ---
  // 论坛（Discuz X3.5）提供 forum.php?mod=ajax&action=deleteattach：属于当前用户的
  // 未绑定附件（pid=0）可以在提交前直接删除。这里只回收 S1Plus 自己上传的 aid，
  // 并且只在消息里不再引用它、且延迟窗口内没有重新引用时才发删除请求；
  // 提交（含快捷键）一旦发生就把已上传的 aid 转为“已结算”，不再自动删除。
  const S1P_PASTE_ATTACH_RECYCLE_DELAY_MS = 1200;
  const S1P_PASTE_ATTACH_DELETE_TIMEOUT_MS = 15000;
  const S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP = "reply-popup";
  const S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY = "quick-reply";
  const S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR = "advanced-editor";

  const s1pPasteAttachOwnedAids = new Set();
  const s1pPasteAttachOwnedAidScopes = new Map();
  const s1pPasteAttachDeletedAids = new Set();
  const s1pPasteAttachSettledAids = new Set();
  const s1pPasteAttachAbandonedAids = new Set();
  const s1pPasteAttachDeleteInFlight = new Set();
  const s1pPasteAttachRecycleTimers = new Map();
  const s1pPasteAttachConfirmTimers = new Map();
  const s1pPasteAttachObservers = new WeakMap();
  let s1pPasteAttachRecycleInitialized = false;

  const normalizeS1pPasteAttachAid = (aid) => {
    const parsed = Number.parseInt(String(aid ?? ""), 10);
    return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : "";
  };

  const markS1pPasteAttachOwnedAid = (aid, scope) => {
    const normalized = normalizeS1pPasteAttachAid(aid);
    if (!normalized) return false;
    if (
      s1pPasteAttachSettledAids.has(normalized) ||
      s1pPasteAttachAbandonedAids.has(normalized)
    ) {
      return false;
    }
    s1pPasteAttachOwnedAids.add(normalized);
    if (scope) {
      s1pPasteAttachOwnedAidScopes.set(normalized, scope);
    }
    return true;
  };

  // 弹窗回复和快速回复框会同时存在，各自回收自己的 aid；没有记录 scope 的
  // aid（旧调用 / 测试）沿用原来的“所有 scope 都可回收”行为。
  const isS1pPasteAttachOwnedAidInScope = (aid, scope) => {
    const ownedScope = s1pPasteAttachOwnedAidScopes.get(aid);
    return !ownedScope || ownedScope === scope;
  };

  const stripS1pPasteAttachTagFromText = (value, aid) => {
    const tag = `[attachimg]${aid}[/attachimg]`;
    return String(value ?? "").split(tag).join("");
  };

  const readS1pPasteAttachFormValue = (form, name) => {
    try {
      const input = form?.querySelector?.(`input[name="${name}"]`);
      const value = typeof input?.value === "string" ? input.value.trim() : "";
      return /^\d+$/.test(value) ? value : "0";
    } catch (_) {
      return "0";
    }
  };

  // 论坛 deleteattach 要求带上当前表单的 formhash（与 forum_post.js 的
  // appendAttachDel 一致），否则服务端不会删除。
  const normalizeS1pPasteAttachFormHash = (formhash) => {
    const value = String(formhash ?? "").trim();
    return /^[0-9a-zA-Z]{4,16}$/.test(value) ? value : "";
  };

  const readS1pPasteAttachFormHash = (form) => {
    try {
      const input = form?.querySelector?.('input[name="formhash"]');
      const value = typeof input?.value === "string" ? input.value.trim() : "";
      return normalizeS1pPasteAttachFormHash(value);
    } catch (_) {
      return "";
    }
  };

  const buildS1pPasteAttachDeleteUrl = (aid, tid, pid, formhash) => {
    const normalizedFormHash = normalizeS1pPasteAttachFormHash(formhash);
    return (
      "forum.php?mod=ajax&action=deleteattach&inajax=yes" +
      (normalizedFormHash ? `&formhash=${normalizedFormHash}` : "") +
      `&tid=${/^\d+$/.test(String(tid)) ? tid : "0"}` +
      `&pid=${/^\d+$/.test(String(pid)) ? pid : "0"}` +
      `&aids[]=${normalizeS1pPasteAttachAid(aid)}`
    );
  };

  // 论坛 deleteattach 返回 CDATA 包裹的实际删除数量。
  const parseS1pPasteAttachDeleteCount = (text) => {
    const source = String(text ?? "");
    const cdata = /\[CDATA\[(\d+)\]\]/.exec(source);
    if (cdata) return Number.parseInt(cdata[1], 10);
    const trimmed = source.trim();
    return /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : NaN;
  };

  // 提交后不再自动删除已结算附件。scope 用于只结算当前输入区：
  // 弹窗回复与快速回复框可能同时存在，一个入口提交不能跳过另一个入口的回收。
  // 不传 scope 时结算全部（测试 seam 与未标 scope 的旧调用）。
  const settleS1pPasteAttachments = (scope = "") => {
    const settleScope = typeof scope === "string" ? scope : "";
    if (settleScope) {
      const recycleTimer = s1pPasteAttachRecycleTimers.get(settleScope);
      if (recycleTimer) {
        window.clearTimeout(recycleTimer);
        s1pPasteAttachRecycleTimers.delete(settleScope);
      }
      const confirmTimer = s1pPasteAttachConfirmTimers.get(settleScope);
      if (confirmTimer) {
        window.clearTimeout(confirmTimer);
        s1pPasteAttachConfirmTimers.delete(settleScope);
      }
    } else {
      s1pPasteAttachRecycleTimers.forEach((timer) =>
        window.clearTimeout(timer)
      );
      s1pPasteAttachRecycleTimers.clear();
      s1pPasteAttachConfirmTimers.forEach((timer) =>
        window.clearTimeout(timer)
      );
      s1pPasteAttachConfirmTimers.clear();
    }
    for (const aid of [...s1pPasteAttachOwnedAids]) {
      if (settleScope && !isS1pPasteAttachOwnedAidInScope(aid, settleScope)) {
        continue;
      }
      s1pPasteAttachSettledAids.add(aid);
      s1pPasteAttachOwnedAids.delete(aid);
      s1pPasteAttachOwnedAidScopes.delete(aid);
    }
  };

  const deleteS1pPasteAttachment = async (aid, form) => {
    const normalized = normalizeS1pPasteAttachAid(aid);
    if (!normalized) return false;
    if (s1pPasteAttachDeletedAids.has(normalized)) return true;
    if (!s1pPasteAttachOwnedAids.has(normalized)) return false;
    if (
      s1pPasteAttachSettledAids.has(normalized) ||
      s1pPasteAttachAbandonedAids.has(normalized)
    ) {
      return false;
    }
    if (s1pPasteAttachDeleteInFlight.has(normalized)) return false;
    s1pPasteAttachDeleteInFlight.add(normalized);
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller
      ? window.setTimeout(
        () => controller.abort(),
        S1P_PASTE_ATTACH_DELETE_TIMEOUT_MS
      )
      : 0;
    try {
      const url = buildS1pPasteAttachDeleteUrl(
        normalized,
        readS1pPasteAttachFormValue(form, "tid"),
        readS1pPasteAttachFormValue(form, "pid"),
        readS1pPasteAttachFormHash(form)
      );
      const response = await fetch(url, {
        method: "GET",
        credentials: "same-origin",
        signal: controller?.signal,
      });
      const text = await response.text();
      const count = parseS1pPasteAttachDeleteCount(text);
      if (response.ok && Number.isFinite(count) && count > 0) {
        s1pPasteAttachDeletedAids.add(normalized);
        s1pPasteAttachOwnedAids.delete(normalized);
        s1pPasteAttachOwnedAidScopes.delete(normalized);
        s1pRecordDiagnosticEvent("reply_image_paste.attach_deleted", {
          module: "reply-image-paste",
          status: "success",
          message: "已删除不再引用的粘贴附件",
          details: { aid: normalized },
        });
        return true;
      }
      // 论坛拒绝了删除（已绑定、非本人、接口不存在等）：不再重复请求。
      s1pPasteAttachAbandonedAids.add(normalized);
      s1pRecordDiagnosticEvent("reply_image_paste.attach_delete_refused", {
        module: "reply-image-paste",
        status: "skipped",
        message: "论坛未删除粘贴附件",
        details: {
          aid: normalized,
          httpStatus: response?.status,
          responseText: String(text ?? "").slice(0, 200),
        },
      });
      return false;
    } catch (error) {
      s1pPasteAttachAbandonedAids.add(normalized);
      s1pRecordDiagnosticEvent("reply_image_paste.attach_delete_failed", {
        module: "reply-image-paste",
        level: "warn",
        status: "failure",
        message: "删除粘贴附件失败",
        details: { aid: normalized, error },
      });
      return false;
    } finally {
      if (timer) {
        window.clearTimeout(timer);
      }
      s1pPasteAttachDeleteInFlight.delete(normalized);
    }
  };

  const readS1pPasteAttachScope = (scope) => {
    try {
      if (scope === S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP) {
        const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
        const textarea = popup?.querySelector?.(
          `#${S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID}`
        );
        if (!popup || !textarea) return null;
        return {
          form:
            textarea.form ||
            popup.querySelector(`#${S1P_REPLY_IMAGE_PASTE_FORM_ID}`),
          textarea,
          editableBody: null,
          referenced: collectS1pReplyImagePasteReferencedAidsFromText(
            textarea.value
          ),
        };
      }
      if (scope === S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY) {
        const textarea = document.getElementById(
          S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID
        );
        if (!textarea) return null;
        const form =
          textarea.form ||
          document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
        if (!form || typeof form.contains !== "function") return null;
        if (!form.contains(textarea)) return null;
        return {
          form,
          textarea,
          editableBody: null,
          referenced: collectS1pReplyImagePasteReferencedAidsFromText(
            textarea.value
          ),
        };
      }
      const form = getS1pAdvancedEditorForm();
      if (!form) return null;
      const textMode = isS1pAdvancedEditorTextMode();
      const textarea = textMode
        ? document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID)
        : null;
      const editableBody =
        textMode || !isS1pAdvancedEditorFormAlive()
          ? null
          : getS1pAdvancedEditorIframe()?.contentDocument?.body || null;
      return {
        form,
        textarea,
        editableBody,
        referenced: collectS1pAdvancedEditorReferencedAids(),
      };
    } catch (_) {
      return null;
    }
  };

  const stripS1pPasteAttachReference = (snapshot, aid) => {
    let stripped = false;
    const textarea = snapshot?.textarea;
    if (textarea && typeof textarea.value === "string") {
      const value = textarea.value;
      const nextValue = stripS1pPasteAttachTagFromText(value, aid);
      if (nextValue !== value) {
        const caret = Number.isFinite(textarea.selectionStart)
          ? textarea.selectionStart
          : value.length;
        const nextCaret = Math.max(
          0,
          Math.min(caret - (value.length - nextValue.length), nextValue.length)
        );
        textarea.value = nextValue;
        try {
          textarea.setSelectionRange?.(nextCaret, nextCaret);
        } catch (_) { }
        try {
          textarea.dispatchEvent?.(new Event("input", { bubbles: true }));
        } catch (_) { }
        stripped = true;
      }
    }
    const body = snapshot?.editableBody;
    if (body) {
      body
        .querySelectorAll?.(`img[aid="attachimg_${aid}"]`)
        ?.forEach?.((image) => {
          try {
            image.remove();
            stripped = true;
          } catch (_) { }
        });
    }
    return stripped;
  };

  const reconcileS1pPasteAttachments = (scope, options = {}) => {
    let snapshot = readS1pPasteAttachScope(scope);
    if (!snapshot) return;
    const staleAids = [...snapshot.referenced].filter((aid) =>
      s1pPasteAttachDeletedAids.has(aid)
    );
    if (staleAids.length > 0) {
      staleAids.forEach((aid) => stripS1pPasteAttachReference(snapshot, aid));
      showS1pReplyImagePasteMessage(
        "该图片附件已删除，请重新粘贴图片",
        false
      );
      snapshot = readS1pPasteAttachScope(scope);
      if (!snapshot) return;
    }
    if (scope === S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR) {
      reconcileS1pAdvancedEditorAttachFields();
    } else {
      reconcileS1pMarkedAttachFields(snapshot.form, snapshot.referenced);
    }
    if (options.submitted === true) return;
    const unreferenced = [...s1pPasteAttachOwnedAids].filter(
      (aid) =>
        !snapshot.referenced.has(aid) &&
        isS1pPasteAttachOwnedAidInScope(aid, scope)
    );
    if (unreferenced.length === 0) {
      clearS1pPasteAttachConfirm(scope);
      return;
    }
    // 删除不可撤销：需要连续两轮（跨一个延迟窗口）都没被引用才真正发删除请求，
    // 这样图文模式切换、撤销粘贴这类瞬时状态不会误删附件。
    if (options.confirmed !== true) {
      scheduleS1pPasteAttachConfirm(scope);
      return;
    }
    for (const aid of unreferenced) {
      void deleteS1pPasteAttachment(aid, snapshot.form);
    }
  };

  const clearS1pPasteAttachConfirm = (scope) => {
    const pending = s1pPasteAttachConfirmTimers.get(scope);
    if (!pending) return false;
    window.clearTimeout(pending);
    s1pPasteAttachConfirmTimers.delete(scope);
    return true;
  };

  const scheduleS1pPasteAttachConfirm = (scope) => {
    if (!scope || s1pPasteAttachConfirmTimers.has(scope)) return;
    s1pPasteAttachConfirmTimers.set(
      scope,
      window.setTimeout(() => {
        s1pPasteAttachConfirmTimers.delete(scope);
        reconcileS1pPasteAttachments(scope, { confirmed: true });
      }, S1P_PASTE_ATTACH_RECYCLE_DELAY_MS)
    );
  };

  // 只在延迟窗口结束后才真正删除：撤销粘贴、改写标记这类瞬时状态不会误删附件。
  const scheduleS1pPasteAttachReconcile = (scope) => {
    if (!scope) return;
    const pending = s1pPasteAttachRecycleTimers.get(scope);
    if (pending) {
      window.clearTimeout(pending);
    }
    s1pPasteAttachRecycleTimers.set(
      scope,
      window.setTimeout(() => {
        s1pPasteAttachRecycleTimers.delete(scope);
        reconcileS1pPasteAttachments(scope);
      }, S1P_PASTE_ATTACH_RECYCLE_DELAY_MS)
    );
  };

  const handleS1pPasteAttachInputEvent = (event) => {
    const target = event?.target;
    if (!target || typeof target.closest !== "function") return;
    const textarea = target.closest("textarea");
    if (!textarea) return;
    const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
    if (
      popup &&
      popup.contains(textarea) &&
      textarea.id === S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID
    ) {
      scheduleS1pPasteAttachReconcile(S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP);
      return;
    }
    if (textarea.id === S1P_ADVANCED_EDITOR_TEXTAREA_ID) {
      scheduleS1pPasteAttachReconcile(S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR);
      return;
    }
    if (textarea.id === S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID) {
      scheduleS1pPasteAttachReconcile(S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY);
    }
  };

  const observeS1pPasteAttachEditorDocument = (doc) => {
    try {
      if (!doc?.body) return false;
      if (typeof MutationObserver !== "function") return false;
      if (s1pPasteAttachObservers.has(doc)) return false;
      const observer = new MutationObserver(() => {
        if (!isS1pAdvancedEditorFormAlive()) return;
        scheduleS1pPasteAttachReconcile(
          S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR
        );
      });
      observer.observe(doc.body, { childList: true, subtree: true });
      s1pPasteAttachObservers.set(doc, observer);
      return true;
    } catch (_) {
      return false;
    }
  };

  const initializeS1pPasteAttachRecycle = () => {
    if (s1pPasteAttachRecycleInitialized) return false;
    try {
      document.addEventListener("input", handleS1pPasteAttachInputEvent, true);
      s1pPasteAttachRecycleInitialized = true;
      return true;
    } catch (_) {
      return false;
    }
  };

  /*__S1P_TEST_HOOK_16__*/

  /*__S1P_TEST_HOOK_19__*/

  /*__S1P_TEST_HOOK_21__*/

  return {
    initializeReplyPopupImagePaste,
    initializeAdvancedEditorImagePaste,
  };
};
