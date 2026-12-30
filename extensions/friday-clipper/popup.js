import { encodeClipFragment } from './extractor.js';

const clipBtn = document.getElementById('clip-btn');
const openBtn = document.getElementById('open-app');
const statusEl = document.getElementById('status');

let lastHandoffUrl = null;

function extractVisibleJobFromPage() {
  const isWhite = (v) => {
    const s = String(v || '').replace(/\s+/g, '').toLowerCase();
    return s === 'rgb(255,255,255)' || s === '#fff' || s === '#ffffff' || s === 'white';
  };

  const isNodeHidden = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    const style = window.getComputedStyle(el);
    if (style.display === 'none') return true;
    if (style.visibility === 'hidden' || style.visibility === 'collapse') return true;
    if (Number.parseFloat(style.opacity || '1') === 0) return true;
    if (Number.parseFloat(style.fontSize || '12') <= 0.5) return true;
    if (isWhite(style.color) && (isWhite(style.backgroundColor) || style.backgroundColor === 'rgba(0, 0, 0, 0)')) {
      return true;
    }
    return false;
  };

  const root =
    document.querySelector('main') ||
    document.querySelector('[role="main"]') ||
    document.querySelector('article') ||
    document.body;

  let hiddenNodesRemoved = 0;
  const parts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    let curr = node.parentElement;
    let hidden = false;
    while (curr && curr !== root.parentElement) {
      if (isNodeHidden(curr)) {
        hidden = true;
        break;
      }
      curr = curr.parentElement;
    }
    if (hidden) {
      hiddenNodesRemoved += 1;
    } else {
      const txt = (node.nodeValue || '').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '').trim();
      if (txt) parts.push(txt);
    }
    node = walker.nextNode();
  }

  const h1 = document.querySelector('h1');
  const ogSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content');

  return {
    title: (h1?.innerText || document.title || '').trim(),
    company: (ogSite || window.location.hostname.replace(/^www\./, '')).trim(),
    location: '',
    sourceUrl: window.location.href,
    source: 'user_clip',
    freshnessStatus: 'USER_CLIPPED_UNVERIFIED',
    hiddenNodesRemoved,
    capturedAt: new Date().toISOString(),
    rawDescription: parts.join('\n').slice(0, 30000),
  };
}

clipBtn?.addEventListener('click', async () => {
  statusEl.textContent = 'Reading active tab...';
  clipBtn.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('No active tab found.');

    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractVisibleJobFromPage,
    });

    const payload = result?.result;
    if (!payload) throw new Error('Could not extract job content from tab.');

    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    const fragment = encodeClipFragment(payload);
    lastHandoffUrl = `https://friday.local/#clip=${fragment}`;
    openBtn.style.display = 'block';
    statusEl.textContent = `Copied sanitized job JSON!\nTitle: ${payload.title}\nHidden nodes stripped: ${payload.hiddenNodesRemoved}`;
  } catch (err) {
    statusEl.textContent = `Clip failed: ${err?.message || err}`;
  } finally {
    clipBtn.disabled = false;
  }
});

openBtn?.addEventListener('click', () => {
  if (lastHandoffUrl) {
    chrome.tabs.create({ url: lastHandoffUrl });
  }
});
