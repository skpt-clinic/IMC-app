// ============================================================================
/* IMC Plus - GAS Bridge Proxy */
(() => {
  'use strict';
  if (window.__imcGasBridgeProxyInstalled) return;
  window.__imcGasBridgeProxyInstalled = true;

  const GAS_EXEC_URL = 'https://script.google.com/macros/s/AKfycbwX2sfrMQ8MHHsErc8oWMxPgxgqcMEWvItG2vuCohr0MFj4f-h572mpM2h9MKEGPrde/exec';
  const BRIDGE_URL = `${GAS_EXEC_URL}?view=bridge`;
  const READY_TIMEOUT_MS = 12000;
  const CALL_TIMEOUT_MS = 60000;
  const POST_TIMEOUT_MS = 45000;

  let bridgeFrame = null;
  let ready = false;
  let seq = 0;
  const pending = new Map();

  function destroyFrame() {
    if (bridgeFrame && bridgeFrame.parentNode) {
      bridgeFrame.parentNode.removeChild(bridgeFrame);
    }
    bridgeFrame = null;
    ready = false;
  }

  function ensureFrame(forceReload = false) {
    if (forceReload) destroyFrame();
    if (bridgeFrame && bridgeFrame.contentWindow) return;
    if (!document.body) return;

    bridgeFrame = document.createElement('iframe');
    bridgeFrame.src = BRIDGE_URL;
    bridgeFrame.title = 'GAS Bridge';
    bridgeFrame.setAttribute('aria-hidden', 'true');
    bridgeFrame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10000px;top:-10000px;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(bridgeFrame);
    ready = false;
  }

  function prewarm() {
    if (document.body) {
      ensureFrame(false);
    } else {
      document.addEventListener('DOMContentLoaded', () => ensureFrame(false), { once: true });
    }
  }

  function postToBridgeFrames(payload) {
    const queue = [bridgeFrame?.contentWindow];
    const visited = new Set();
    while (queue.length) {
      const target = queue.shift();
      if (!target || visited.has(target)) continue;
      visited.add(target);
      try { target.postMessage(payload, '*'); } catch (_) {}
      try {
        for (let i = 0; i < target.frames.length; i++) queue.push(target.frames[i]);
      } catch (_) {}
    }
  }

  window.addEventListener('message', event => {
    const data = event.data || {};
    if (data.type === 'bridge-ready') { ready = true; return; }
    if (data.type !== 'bridge-response') return;
    const p = pending.get(data.id); if (!p) return;
    clearTimeout(p.timer);
    pending.delete(data.id);
    if (data.ok) p.resolve(data.result);
    else p.reject(new Error(data.error?.message || 'GAS Bridge error'));
  });

  async function callViaHttpPost(method, args = []) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), POST_TIMEOUT_MS);
    try {
      const resp = await fetch(GAS_EXEC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ method, args }),
        redirect: 'follow',
        signal: controller.signal
      });
      if (!resp.ok) throw new Error(`GAS HTTP ${resp.status}`);
      const text = await resp.text();
      if (!text || text.trim().startsWith('<')) {
        throw new Error('GAS doPost returned HTML instead of JSON');
      }
      const parsed = JSON.parse(text);
      if (parsed && parsed.ok === false) {
        throw new Error(parsed.error?.message || parsed.message || 'GAS error');
      }
      return parsed && parsed.result !== undefined ? parsed.result : parsed;
    } finally {
      clearTimeout(timer);
    }
  }

  function waitForReady(timeoutMs) {
    if (ready && bridgeFrame?.contentWindow) return Promise.resolve();
    ensureFrame(false);
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const wait = setInterval(() => {
        if (ready && bridgeFrame?.contentWindow) {
          clearInterval(wait);
          resolve();
          return;
        }
        if (Date.now() - started > timeoutMs) {
          clearInterval(wait);
          reject(new Error('GAS Bridge timeout'));
        }
      }, 200);
    });
  }

  async function callViaIframeBridge(method, args = []) {
    await waitForReady(READY_TIMEOUT_MS);

    return new Promise((resolve, reject) => {
      if (!bridgeFrame?.contentWindow) {
        reject(new Error('GAS Bridge iframe unavailable'));
        return;
      }
      const id = `imc-${Date.now()}-${++seq}`;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error('GAS Bridge call timeout'));
        }
      }, CALL_TIMEOUT_MS);

      pending.set(id, { resolve, reject, timer });
      postToBridgeFrames({ type: 'bridge-call', id, method, args });
    });
  }

  window.gasBridgeCall = async (method, args = []) => {
    try {
      return await callViaHttpPost(method, args);
    } catch (postErr) {
      console.warn('[GASBridge] Direct POST unavailable, trying iframe bridge:', postErr?.message || postErr);
      return await callViaIframeBridge(method, args);
    }
  };
  window.resetGasBridge = () => ensureFrame(true);

  prewarm();
})();
