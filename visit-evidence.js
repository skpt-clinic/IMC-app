// ================================================================
// VISIT EVIDENCE PHOTO - OPD / SOAP
// Private Supabase Storage, client-side compression, mobile camera
// ================================================================
(function () {
  const BUCKET = 'visit-evidence';
  const MAX_PHOTOS_PER_VISIT = 3;
  const MAX_OUTPUT_BYTES = 900 * 1024;
  const MAX_DIMENSION = 1600;
  const JPEG_QUALITY = 0.72;
  const state = { OPD: [], SOAP: [] };
  const existingState = { OPD: [], SOAP: [] };
  const existingKeys = { OPD: '', SOAP: '' };
  const boundForms = { OPD: null, SOAP: null };

  function getForm(type) { return document.getElementById(type === 'OPD' ? 'opd-form' : 'soap-note-form'); }
  function getId(type, form) {
    const name = type === 'OPD' ? 'RecordID' : 'SOAPNoteID';
    return form?.querySelector(`[name="${name}"]`)?.value?.trim() || '';
  }
  function getPatientId(form) {
    const fromForm = form?.querySelector('[name="PatientID"]')?.value?.trim() || '';
    if (fromForm) return fromForm;
    const fromDataset = String(form?.dataset?.patientId || '').trim();
    if (fromDataset) return fromDataset;
    if (typeof window.getCurrentPatientIdForEvidence === 'function') {
      const id = String(window.getCurrentPatientIdForEvidence() || '').trim();
      if (id) return id;
    }
    // currentPatient is declared with top-level `let` in app.js, so it is not
    // guaranteed to be a property of window.  Read the lexical binding too.
    try {
      if (typeof currentPatient !== 'undefined' && currentPatient?.PatientID) {
        return String(currentPatient.PatientID).trim();
      }
    } catch (_) {}
    return String(window.currentPatient?.PatientID || '').trim();
  }

  function injectUI(form, type) {
    if (!form) return;
    const patientId = getPatientId(form);
    if (patientId) form.dataset.patientId = patientId;
    if (boundForms[type] !== form) {
      boundForms[type] = form;
      state[type] = [];
      existingState[type] = [];
      existingKeys[type] = '';
    }
    if (form.querySelector('.visit-evidence-section')) return;
    const section = document.createElement('fieldset');
    section.className = 'visit-evidence-section border p-3 rounded bg-amber-50/50 mt-3';
    section.innerHTML = `
      <legend class="text-lg font-semibold float-none w-auto px-2"><i class="bi bi-camera-fill text-amber-600 me-1"></i> ภาพถ่ายหลักฐานการเยี่ยม</legend>
      <div class="small text-slate-600 mb-2">ถ่ายภาพสถานที่/สภาพแวดล้อม/การให้บริการเพื่อเป็นหลักฐานการเยี่ยม โดยหลีกเลี่ยงการถ่ายใบหน้าหรือข้อมูลส่วนบุคคลที่ไม่จำเป็น</div>
      <div class="d-flex flex-wrap gap-2 align-items-center">
        <label class="btn btn-warning mb-0"><i class="bi bi-camera-fill me-1"></i> ถ่ายภาพหลักฐาน
          <input type="file" accept="image/*" capture="environment" class="visit-evidence-input d-none" data-evidence-type="${type}">
        </label>
        <span class="text-xs text-slate-500 evidence-count">ยังไม่มีภาพ</span>
      </div>
      <div class="visit-evidence-preview grid grid-cols-2 md:grid-cols-3 gap-2 mt-3"></div>
      <div class="text-xs text-slate-500 mt-2">สูงสุด ${MAX_PHOTOS_PER_VISIT} ภาพ ระบบจะย่อขนาดอัตโนมัติเพื่อลดเวลาอัปโหลด</div>`;
    const submitButton = Array.from(form.querySelectorAll('button')).find(b => /บันทึก OPD Card|บันทึก SOAP Note/.test(b.textContent || ''));
    if (submitButton?.parentElement) submitButton.parentElement.before(section); else form.appendChild(section);
    section.querySelector('.visit-evidence-input').addEventListener('change', e => handleFiles(type, e.target.files));
    render(type);
  }

  async function handleFiles(type, fileList) {
    const files = Array.from(fileList || []).filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    const room = MAX_PHOTOS_PER_VISIT - state[type].length;
    if (room <= 0) return Swal.fire({ icon: 'info', title: 'เพิ่มภาพไม่ได้', text: `Visit นี้แนบได้สูงสุด ${MAX_PHOTOS_PER_VISIT} ภาพ` });
    showLoading('กำลังเตรียมภาพหลักฐาน...');
    try {
      for (const file of files.slice(0, room)) state[type].push({ blob: await compressImage(file), capturedAt: new Date().toISOString(), originalName: file.name });
      render(type); Swal.close();
    } catch (error) { Swal.close(); showError({ message: 'ไม่สามารถเตรียมภาพได้: ' + (error.message || error) }); }
  }

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          const ctx = canvas.getContext('2d', { alpha: false }); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const finish = quality => canvas.toBlob(blob => {
            if (!blob) return reject(new Error('ไม่สามารถสร้างไฟล์ภาพได้'));
            if (blob.size <= MAX_OUTPUT_BYTES || quality <= 0.45) resolve(blob); else finish(Math.max(0.45, quality - 0.08));
          }, 'image/jpeg', quality);
          finish(JPEG_QUALITY);
        } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านภาพไม่สำเร็จ')); };
      img.src = url;
    });
  }

  function render(type) {
    const form = getForm(type); const section = form?.querySelector('.visit-evidence-section'); if (!section) return;
    const total = state[type].length + existingState[type].length;
    section.querySelector('.evidence-count').textContent = total ? `แนบแล้ว ${total} ภาพ (${state[type].length} ภาพใหม่)` : 'ยังไม่มีภาพ';
    const preview = section.querySelector('.visit-evidence-preview'); preview.innerHTML = '';
    existingState[type].forEach((item, index) => {
      const card = document.createElement('div'); card.className = 'relative rounded-lg overflow-hidden border border-slate-200 bg-white';
      const img = document.createElement('img'); img.src = item.url; img.className = 'w-full h-32 object-cover'; img.alt = `ภาพหลักฐานเดิม ${index + 1}`;
      const caption = document.createElement('div'); caption.className = 'small px-2 py-1 text-slate-600'; caption.textContent = item.fileName || `ภาพเดิม ${index + 1}`;
      card.append(img, caption); preview.appendChild(card);
    });
    state[type].forEach((item, index) => {
      const url = URL.createObjectURL(item.blob);
      const card = document.createElement('div'); card.className = 'relative rounded-lg overflow-hidden border border-slate-200 bg-white';
      const img = document.createElement('img'); img.src = url; img.className = 'w-full h-32 object-cover'; img.alt = `หลักฐานการเยี่ยม ${index + 1}`;
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'absolute top-1 right-1 btn btn-sm btn-danger rounded-full'; btn.innerHTML = '<i class="bi bi-x"></i>'; btn.setAttribute('aria-label', 'ลบภาพ');
      btn.onclick = () => { state[type].splice(index, 1); URL.revokeObjectURL(url); render(type); };
      card.append(img, btn); preview.appendChild(card);
    });
  }

  async function uploadEvidence(type, recordId, patientId) {
    const uploaded = [];
    for (let i = 0; i < state[type].length; i++) {
      const item = state[type][i]; const path = `${patientId}/${type}/${recordId}/${Date.now()}_${i + 1}.jpg`;
      const { error } = await window.supabaseClient.storage.from(BUCKET).upload(path, item.blob, { contentType: 'image/jpeg', upsert: false });
      if (error) { if (uploaded.length) await window.supabaseClient.storage.from(BUCKET).remove(uploaded.map(u => u.path)); throw new Error(`อัปโหลดภาพที่ ${i + 1} ไม่สำเร็จ: ${error.message}`); }
      uploaded.push({ path, capturedAt: item.capturedAt, fileName: item.originalName || `visit-${i + 1}.jpg`, size: item.blob.size });
    }
    return uploaded;
  }

  async function waitForRecord(type, recordId, patientId) {
    const table = type === 'OPD' ? 'OPDRecords' : 'SOAPNotes'; const idColumn = type === 'OPD' ? 'RecordID' : 'SOAPNoteID';
    for (let attempt = 0; attempt < 15; attempt++) {
      const { data, error } = await window.supabaseClient.from(table).select(idColumn).eq(idColumn, recordId).eq('PatientID', patientId).maybeSingle();
      if (!error && data) return true; await new Promise(r => setTimeout(r, 500));
    }
    return false;
  }

  async function saveMetadata(type, recordId, patientId, uploaded) {
    if (!uploaded.length) return;
    const { data: authData } = await window.supabaseClient.auth.getUser();
    const rows = uploaded.map(item => ({ VisitType: type, VisitRecordID: recordId, PatientID: patientId, StoragePath: item.path, FileName: item.fileName, MimeType: 'image/jpeg', FileSize: item.size, CapturedAt: item.capturedAt, CreatedBy: authData?.user?.id || null }));
    const { error } = await window.supabaseClient.from('VisitEvidence').insert(rows);
    if (error) throw new Error('บันทึกข้อมูลภาพหลักฐานไม่สำเร็จ: ' + error.message);
  }

  function ensureRecordId(type, form) {
    const name = type === 'OPD' ? 'RecordID' : 'SOAPNoteID'; let id = getId(type, form);
    if (!id) { id = `VISIT-${type}-${crypto.randomUUID()}`; const input = form.querySelector(`[name="${name}"]`); if (input) input.value = id; }
    return id;
  }

  async function runSubmit(type, original, callback) {
    const form = getForm(type); if (!form) return original(callback);
    const patientId = getPatientId(form); if (!patientId) return showError({ message: 'ไม่พบรหัสผู้ป่วยสำหรับแนบภาพหลักฐาน' });
    const existingId = getId(type, form); const recordId = ensureRecordId(type, form);
    if (!existingId && state[type].length === 0) return Swal.fire({ icon: 'warning', title: 'ต้องแนบภาพหลักฐาน', text: 'กรุณาถ่ายภาพหลักฐานการเยี่ยมอย่างน้อย 1 ภาพก่อนบันทึก Visit นี้', confirmButtonText: 'รับทราบ' });
    let uploaded = [];
    try {
      showLoading('กำลังอัปโหลดภาพหลักฐาน...');
      uploaded = await uploadEvidence(type, recordId, patientId);
      await original(callback);
      if (uploaded.length) {
        if (!await waitForRecord(type, recordId, patientId)) throw new Error('บันทึก Visit ไม่พบในฐานข้อมูลหลังจากรอ 7.5 วินาที');
        await saveMetadata(type, recordId, patientId, uploaded); state[type] = []; render(type);
      }
    } catch (error) {
      if (uploaded.length) await window.supabaseClient.storage.from(BUCKET).remove(uploaded.map(u => u.path));
      showError({ message: error.message || String(error) });
    }
  }

  function install() {
    const originalOpd = window.handleOpdFormSubmit;
    if (typeof originalOpd === 'function') window.handleOpdFormSubmit = function (callback) { return runSubmit('OPD', originalOpd, callback); };
    const originalSoap = window.handleSoapNoteSubmit;
    if (typeof originalSoap === 'function') window.handleSoapNoteSubmit = function (callback) { return runSubmit('SOAP', originalSoap, callback); };
    const observer = new MutationObserver(() => { injectUI(getForm('OPD'), 'OPD'); injectUI(getForm('SOAP'), 'SOAP'); });
    observer.observe(document.body, { childList: true, subtree: true }); injectUI(getForm('OPD'), 'OPD'); injectUI(getForm('SOAP'), 'SOAP');
    window.visitEvidence = {
      getState: type => state[type] || [],
      list: async (type, recordId) => { const { data, error } = await window.supabaseClient.from('VisitEvidence').select('*').eq('VisitType', type).eq('VisitRecordID', recordId).order('CapturedAt', { ascending: true }); if (error) throw error; return data || []; },
      load: async (type, recordId) => {
        const form = getForm(type);
        if (!form || !recordId) return;
        form.dataset.evidenceRecordId = recordId;
        if (existingKeys[type] === recordId) return;
        existingKeys[type] = recordId;
        existingState[type] = [];
        render(type);
        try {
          const rows = await window.visitEvidence.list(type, recordId);
          existingState[type] = await Promise.all(rows.map(async row => ({ ...row, url: await window.visitEvidence.signedUrl(row.StoragePath) })));
          if (getId(type, form) === recordId) render(type);
        } catch (error) { console.warn('[VisitEvidence] โหลดภาพเดิมไม่สำเร็จ:', error); }
      },
      signedUrl: async path => { const { data, error } = await window.supabaseClient.storage.from(BUCKET).createSignedUrl(path, 300); if (error) throw error; return data?.signedUrl || ''; }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
