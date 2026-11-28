// ============================================================================
/* IMC Plus - GAS Bridge Proxy */
(() => {
  'use strict';
  if (window.__imcGasBridgeProxyInstalled) return;
  window.__imcGasBridgeProxyInstalled = true;

  const BRIDGE_URL = 'https://script.google.com/macros/s/AKfycbwX2sfrMQ8MHHsErc8oWMxPgxgqcMEWvItG2vuCohr0MFj4f-h572mpM2h9MKEGPrde/exec?view=bridge';
  const READY_TIMEOUT_MS = 45000;
  const CALL_TIMEOUT_MS = 90000;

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
    // Apps Script wraps HtmlService pages in nested cross-origin frames.
    // Broadcast to the web app frame and its descendants; only Bridge.html
    // handles bridge-call, while its bridge-ready/response messages target us.
    const queue = [bridgeFrame?.contentWindow];
    const visited = new Set();
    while (queue.length) {
      const target = queue.shift();
      if (!target || visited.has(target)) continue;
      visited.add(target);
      try { target.postMessage(payload, '*'); } catch (error) {
        console.warn('[GASBridge] Could not message a frame:', error);
      }
      try {
        for (let i = 0; i < target.frames.length; i++) queue.push(target.frames[i]);
      } catch (_) {
        // Cross-origin frame enumeration may be restricted by some browsers.
      }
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
        if (bridgeFrame?.contentWindow) {
          postToBridgeFrames({ type: 'bridge-ping' });
        }
        if (Date.now() - started > timeoutMs) {
          clearInterval(wait);
          reject(new Error('GAS Bridge timeout'));
        }
      }, 400);
    });
  }

  async function invokeBridge(method, args = [], attempt = 0) {
    try {
      await waitForReady(READY_TIMEOUT_MS);
    } catch (err) {
      if (attempt < 1) {
        console.warn('[GASBridge] Ready timeout, resetting iframe and retrying once...');
        ensureFrame(true);
        return invokeBridge(method, args, attempt + 1);
      }
      destroyFrame();
      throw err;
    }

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

  window.gasBridgeCall = (method, args = []) => invokeBridge(method, args, 0);
  window.resetGasBridge = () => ensureFrame(true);

  prewarm();
})();
