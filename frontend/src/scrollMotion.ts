// Hiệu ứng khi cuộn: mỗi phần chỉ "sống dậy" một lần, lúc người dùng cuộn tới nó.
// - Tờ giấy note được dán lên bảng (rơi nhẹ, xoay chút, rồi đinh ghim cắm xuống).
// - Băng dính ở nhãn cột được kéo ra.
// - Thanh "ai đang ôm bao nhiêu việc" dài dần ra, con số đếm lên.
// - Dải lịch (Gantt) trượt dài ra theo từng ngày làm việc.
// Phần đã nằm sẵn trên màn hình lúc hiện ra thì giữ nguyên, không nhảy múa.
// Người dùng bật "giảm chuyển động" thì không chạy gì cả.

type Effect = "stick" | "tape" | "grow" | "gantt" | "line";

// Thứ tự quan trọng: phần tử khớp quy tắc đầu tiên sẽ dùng hiệu ứng đó.
const RULES: Array<{ selector: string; effect: Effect }> = [
  { selector: ".kanban-card", effect: "stick" },
  { selector: ".setup-method-card", effect: "stick" },
  { selector: ".template-card", effect: "stick" },
  { selector: ".template-note", effect: "stick" },
  { selector: ".health-card", effect: "stick" },
  { selector: ".health-fix", effect: "stick" },
  { selector: ".kanban-column-head", effect: "tape" },
  { selector: ".load-bars", effect: "grow" },
  { selector: ".chain-list", effect: "line" },
  { selector: ".daily-gantt-row:not(.daily-gantt-head)", effect: "gantt" },
];

// Con số đếm lên khi phần chứa nó hiện ra (kể cả lúc mới mở trang).
const COUNT_SELECTOR = ".health-answer, .load-days";

const seen = new WeakSet<Element>();
const counted = new WeakSet<Element>();
let observer: IntersectionObserver | null = null;
// Các phần tử cùng hiện ra một lượt thì cách nhau một nhịp nhỏ.
let batch: HTMLElement[] = [];
let batchFrame = 0;

function reducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isBelowFold(el: Element) {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false; // đang ẩn: coi như đã thấy, không làm gì
  return rect.top > window.innerHeight * 0.92;
}

function countUp(root: Element) {
  const targets = root.matches(COUNT_SELECTOR) ? [root] : Array.from(root.querySelectorAll(COUNT_SELECTOR));
  for (const target of targets) {
    if (counted.has(target)) continue;
    counted.add(target);
    // Chỉ đổi giá trị của nút chữ có sẵn (React vẫn giữ đúng nút đó), không thay nút mới.
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    let node: Text | null = null;
    let match: RegExpMatchArray | null = null;
    while ((node = walker.nextNode() as Text | null)) {
      match = node.nodeValue?.match(/\d+/) ?? null;
      if (match) break;
    }
    if (!node || !match || match.index === undefined) continue;
    const textNode = node;
    const original = textNode.nodeValue ?? "";
    const end = Number(match[0]);
    if (!Number.isFinite(end) || end < 2 || end > 999) continue;
    const before = original.slice(0, match.index);
    const after = original.slice(match.index + match[0].length);
    const duration = Math.min(900, 380 + end * 30);
    const start = performance.now();
    let last = original;
    const step = (now: number) => {
      // React vừa cập nhật chữ thì dừng ngay, không ghi đè số mới.
      if (textNode.nodeValue !== last) return;
      // Mốc của khung hình có thể sớm hơn `start`, không chặn dưới thì số chạy ra âm ("dư -9 ngày").
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      last = t >= 1 ? original : `${before}${Math.round(end * eased)}${after}`;
      textNode.nodeValue = last;
      if (t < 1) requestAnimationFrame(step);
    };
    last = `${before}0${after}`;
    textNode.nodeValue = last;
    requestAnimationFrame(step);
  }
}

function prepareGantt(row: HTMLElement) {
  row.querySelectorAll<HTMLElement>(".daily-work-seg, .daily-skip-seg, .daily-wait-bar").forEach((seg, index) => {
    seg.style.setProperty("--seg-i", String(Math.min(index, 24)));
  });
}

function prepareLines(el: HTMLElement) {
  Array.from(el.children).forEach((child, index) => {
    (child as HTMLElement).style.setProperty("--line-i", String(Math.min(index, 14)));
  });
}

function finish(el: HTMLElement) {
  el.removeAttribute("data-reveal");
  el.removeAttribute("data-reveal-effect");
  el.style.removeProperty("--reveal-delay");
}

function flushBatch() {
  batchFrame = 0;
  const items = batch.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return ra.top - rb.top || ra.left - rb.left;
  });
  batch = [];
  items.forEach((el, index) => {
    el.style.setProperty("--reveal-delay", `${Math.min(index, 8) * 70}ms`);
    const effect = el.getAttribute("data-reveal-effect");
    if (effect === "gantt") prepareGantt(el);
    if (effect === "line" || effect === "grow") prepareLines(el);
    el.setAttribute("data-reveal", "in");
    countUp(el);
    // Dọn dẹp để không ảnh hưởng kéo thả, hover hay hiệu ứng "XONG" về sau.
    const longest = effect === "gantt" ? 1900 : effect === "line" ? 1500 : 1300;
    window.setTimeout(() => finish(el), longest + Math.min(index, 8) * 70);
  });
}

function reveal(el: HTMLElement) {
  batch.push(el);
  if (!batchFrame) batchFrame = requestAnimationFrame(flushBatch);
}

function register(el: HTMLElement, effect: Effect) {
  if (seen.has(el)) return;
  seen.add(el);
  if (!isBelowFold(el)) {
    countUp(el);
    return;
  }
  el.setAttribute("data-reveal-effect", effect);
  el.setAttribute("data-reveal", "wait");
  observer?.observe(el);
}

function scan(root: ParentNode) {
  for (const { selector, effect } of RULES) {
    if (root instanceof HTMLElement && root.matches(selector)) register(root, effect);
    root.querySelectorAll<HTMLElement>(selector).forEach((el) => register(el, effect));
  }
  if (root instanceof Element && root.matches(COUNT_SELECTOR) && !root.closest("[data-reveal='wait']")) countUp(root);
  root.querySelectorAll(COUNT_SELECTOR).forEach((el) => {
    if (!el.closest("[data-reveal='wait']")) countUp(el);
  });
}

export function startScrollMotion() {
  if (typeof window === "undefined" || !("IntersectionObserver" in window) || reducedMotion()) return;
  document.documentElement.classList.add("scroll-motion");

  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer?.unobserve(entry.target);
      reveal(entry.target as HTMLElement);
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });

  // React thêm phần mới khi chuyển trang hay thêm việc: gom lại quét một lần mỗi khung hình.
  let pending: Element[] = [];
  let frame = 0;
  const mutations = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node instanceof Element) pending.push(node);
      });
    }
    if (pending.length && !frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        const nodes = pending;
        pending = [];
        nodes.forEach((node) => { if (node.isConnected) scan(node); });
      });
    }
  });
  mutations.observe(document.body, { childList: true, subtree: true });
  requestAnimationFrame(() => scan(document.body));

  // Lỡ người dùng tắt chuyển động giữa chừng: hiện hết ngay.
  window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", (event) => {
    if (!event.matches) return;
    document.querySelectorAll<HTMLElement>("[data-reveal]").forEach(finish);
    observer?.disconnect();
    mutations.disconnect();
    document.documentElement.classList.remove("scroll-motion");
  });
}
