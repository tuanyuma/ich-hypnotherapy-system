/**
 * pages/settings.js — Pengaturan Klinik Ber-Tab Rapi (3 Tab):
 * 1. Profil & Operasional (Identitas Klinik, Durasi Sesi, Auto-Logout Idle)
 * 2. Template WhatsApp (Editor + Chip Placeholder + Live Preview Pesan)
 * 3. Asisten AI (Gemini) — Khusus OWNER, deep-link #/settings?tab=ai, validasi AIza... & Uji Koneksi.
 */

import { apiCall } from '../api.js';
import { can, setPublicSettings } from '../auth.js';
import { invalidateAiStatusCache } from '../aiAssistant.js';
import {
  esc,
  renderSkeletonTable,
  confirmDialog,
  clearFieldErrors,
  showFieldErrors,
  setButtonLoading,
  toast
} from '../ui.js';
import { storeGet, storeSet, storeIsFresh } from '../store.js';

const WA_PLACEHOLDERS = [
  ['{client_name}', 'Nama Klien'],
  ['{clinic_name}', 'Nama Klinik'],
  ['{therapist_name}', 'Nama Terapis'],
  ['{date}', 'Tanggal Sesi'],
  ['{time}', 'Jam Sesi'],
  ['{mode}', 'Online/Offline']
];

function renderWaPreview(templateText, clinicName) {
  return String(templateText || '')
    .replace(/\{client_name\}/g, 'Budi Santoso')
    .replace(/\{clinic_name\}/g, clinicName || 'ICH HYPNOTHERAPY')
    .replace(/\{therapist_name\}/g, 'dr. Rina Wijaya, CHt')
    .replace(/\{date\}/g, 'Senin, 30 Nov 2026')
    .replace(/\{time\}/g, '10:00')
    .replace(/\{mode\}/g, 'Offline (Tatap Muka)');
}

export async function renderSettingsPage(container, route) {
  const canEdit = can('settings:edit');
  const canManageAi = can('ai:manage');
  const cacheKey = 'settings:get';
  const forceRefresh = Boolean(route && route.forceRefresh);
  const cached = storeGet(cacheKey);

  const reqTab = route && route.query ? String(route.query.tab || '').toLowerCase() : '';
  let activeTab = (reqTab === 'ai' && canManageAi) ? 'ai' : (reqTab === 'wa' ? 'wa' : 'profile');
  let settingsData = (cached && cached.data) || null;
  let aiCfg = null;

  container.innerHTML = `
    <section class="card">
      <div class="card-header" style="margin-bottom:14px;">
        <div>
          <h2 class="card-title">Pengaturan Sistem &amp; Integrasi</h2>
          <p class="card-desc">
            ${canEdit
              ? 'Kelola identitas klinik, template pengingat WhatsApp, dan konfigurasi Asisten AI dalam tab terpisah.'
              : 'Mode Baca-Saja (Admin). Hanya Pemilik (OWNER) yang dapat mengubah pengaturan sistem.'}
          </p>
        </div>
        ${!canEdit ? '<span class="badge badge-neutral">Read-Only</span>' : ''}
      </div>

      <div class="pill-tabs" id="settings-tabs" role="tablist" aria-label="Kategori Pengaturan">
        <button type="button" class="pill-tab ${activeTab === 'profile' ? 'is-active' : ''}" data-set-tab="profile" role="tab">
          Profil &amp; Operasional
        </button>
        <button type="button" class="pill-tab ${activeTab === 'wa' ? 'is-active' : ''}" data-set-tab="wa" role="tab">
          Template WhatsApp
        </button>
        ${canManageAi ? `
          <button type="button" class="pill-tab ${activeTab === 'ai' ? 'is-active' : ''}" data-set-tab="ai" role="tab">
            ✦ Asisten AI (Gemini)
          </button>
        ` : ''}
      </div>

      <div id="settings-tab-body" class="mt-4"></div>
    </section>
  `;

  const bodyEl = container.querySelector('#settings-tab-body');

  function syncTabButtons() {
    container.querySelectorAll('[data-set-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.setTab === activeTab);
    });
  }

  function renderProfileTab() {
    if (!settingsData) {
      bodyEl.innerHTML = renderSkeletonTable(4);
      return;
    }
    const s = settingsData;
    bodyEl.innerHTML = `
      <form id="settings-profile-form" class="data-fade-in" novalidate>
        <div class="form-grid form-grid-2">
          <div class="field">
            <label for="set-name">Nama Klinik <span class="req-star">*</span></label>
            <input id="set-name" name="clinic_name" class="input" type="text" value="${esc(s.clinic_name || '')}" ${canEdit ? '' : 'disabled'} required>
          </div>
          <div class="field">
            <label for="set-phone">No. Telepon / WhatsApp Klinik</label>
            <input id="set-phone" name="clinic_phone" class="input" type="text" value="${esc(s.clinic_phone || '')}" ${canEdit ? '' : 'disabled'} placeholder="0812-xxxx-xxxx">
          </div>
          <div class="field field-span-full">
            <label for="set-addr">Alamat Klinik</label>
            <input id="set-addr" name="clinic_address" class="input" type="text" value="${esc(s.clinic_address || '')}" ${canEdit ? '' : 'disabled'} placeholder="Alamat lengkap lokasi klinik">
          </div>
          <div class="field">
            <label for="set-dur">Durasi Default Sesi (menit)</label>
            <input id="set-dur" name="default_duration_min" class="input" type="number" min="15" max="240" value="${esc(s.default_duration_min || '60')}" ${canEdit ? '' : 'disabled'}>
            <span class="field-hint">Rentang 15–240 menit untuk pembuatan jadwal baru.</span>
          </div>
          <div class="field">
            <label for="set-idle">Auto-Logout Idle (menit)</label>
            <input id="set-idle" name="idle_logout_min" class="input" type="number" min="5" max="480" value="${esc(s.idle_logout_min || '60')}" ${canEdit ? '' : 'disabled'}>
            <span class="field-hint">Rentang 5–480 menit demi privasi perangkat bersama.</span>
          </div>
        </div>

        ${canEdit ? `
          <div class="settings-action-bar mt-4">
            <span class="text-xs text-muted">Perubahan nama, alamat, dan kontak klinik juga tampil pada halaman Login.</span>
            <button type="submit" class="btn btn-primary" id="btn-save-profile">Simpan Profil &amp; Operasional</button>
          </div>
        ` : ''}
      </form>
    `;

    const form = bodyEl.querySelector('#settings-profile-form');
    const saveBtn = bodyEl.querySelector('#btn-save-profile');
    if (canEdit && form && saveBtn) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearFieldErrors(form);
        setButtonLoading(saveBtn, true, 'Menyimpan...');
        try {
          const updated = await apiCall('settings.update', {
            settings: {
              clinic_name: form.clinic_name.value.trim(),
              clinic_phone: form.clinic_phone.value.trim(),
              clinic_address: form.clinic_address.value.trim(),
              default_duration_min: String(form.default_duration_min.value).trim(),
              idle_logout_min: String(form.idle_logout_min.value).trim()
            }
          }, { write: true });
          settingsData = updated.data.settings || {};
          storeSet(cacheKey, settingsData);
          setPublicSettings({
            clinic_name: settingsData.clinic_name,
            clinic_phone: settingsData.clinic_phone,
            clinic_address: settingsData.clinic_address,
            idle_logout_min: settingsData.idle_logout_min
          });
          const brandEl = document.getElementById('sidebar-clinic-name');
          if (brandEl && settingsData.clinic_name) brandEl.textContent = settingsData.clinic_name;
          toast('Profil & pengaturan operasional berhasil disimpan.', 'success');
        } catch (err) {
          if (err.fields) showFieldErrors(form, err.fields);
          toast(err.message, 'danger');
        } finally {
          setButtonLoading(saveBtn, false);
        }
      });
    }
  }

  function renderWaTab() {
    if (!settingsData) {
      bodyEl.innerHTML = renderSkeletonTable(4);
      return;
    }
    const s = settingsData;
    bodyEl.innerHTML = `
      <form id="settings-wa-form" class="data-fade-in" novalidate>
        <div class="field">
          <label for="set-wa-tpl">Template Pesan Pengingat WhatsApp</label>
          <textarea id="set-wa-tpl" name="wa_reminder_template" class="textarea" rows="5" ${canEdit ? '' : 'disabled'}>${esc(s.wa_reminder_template || '')}</textarea>
          <div class="placeholder-chips mt-2">
            <span class="text-xs text-muted">Sisipkan variabel:</span>
            ${WA_PLACEHOLDERS.map(([token, lbl]) => `
              <button type="button" class="placeholder-chip" data-insert-token="${esc(token)}" ${canEdit ? '' : 'disabled'} title="${esc(lbl)}">${esc(token)}</button>
            `).join('')}
          </div>
        </div>

        <div class="wa-preview-box mt-4">
          <div class="wa-preview-label">Pratinjau Pesan WhatsApp (Contoh)</div>
          <div class="wa-preview-bubble" id="wa-live-preview">${esc(renderWaPreview(s.wa_reminder_template, s.clinic_name))}</div>
        </div>

        ${canEdit ? `
          <div class="settings-action-bar mt-4">
            <span class="text-xs text-muted">Template ini dipakai otomatis oleh tombol WA di Dashboard, Jadwal, dan Kalender.</span>
            <button type="submit" class="btn btn-primary" id="btn-save-wa">Simpan Template WhatsApp</button>
          </div>
        ` : ''}
      </form>
    `;

    const form = bodyEl.querySelector('#settings-wa-form');
    const ta = bodyEl.querySelector('#set-wa-tpl');
    const previewEl = bodyEl.querySelector('#wa-live-preview');
    const saveBtn = bodyEl.querySelector('#btn-save-wa');

    ta?.addEventListener('input', () => {
      previewEl.textContent = renderWaPreview(ta.value, s.clinic_name);
    });

    bodyEl.querySelectorAll('[data-insert-token]').forEach((chip) => {
      chip.addEventListener('click', () => {
        if (!ta || ta.disabled) return;
        const tok = chip.dataset.insertToken;
        const start = ta.selectionStart || ta.value.length;
        const end = ta.selectionEnd || ta.value.length;
        ta.value = ta.value.slice(0, start) + tok + ta.value.slice(end);
        ta.focus();
        ta.setSelectionRange(start + tok.length, start + tok.length);
        previewEl.textContent = renderWaPreview(ta.value, s.clinic_name);
      });
    });

    if (canEdit && form && saveBtn) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearFieldErrors(form);
        setButtonLoading(saveBtn, true, 'Menyimpan...');
        try {
          const updated = await apiCall('settings.update', {
            settings: { wa_reminder_template: ta.value.trim() }
          }, { write: true });
          settingsData = updated.data.settings || {};
          storeSet(cacheKey, settingsData);
          toast('Template WhatsApp berhasil disimpan.', 'success');
        } catch (err) {
          if (err.fields) showFieldErrors(form, err.fields);
          toast(err.message, 'danger');
        } finally {
          setButtonLoading(saveBtn, false);
        }
      });
    }
  }

  function renderAiTab() {
    if (!canManageAi) return;
    if (!aiCfg) {
      bodyEl.innerHTML = renderSkeletonTable(4);
      return;
    }
    const cfg = aiCfg;
    const isInvalidStored = cfg.configured && cfg.key_format_valid === false;
    const badgeHtml = isInvalidStored
      ? '<span class="badge badge-danger">Format Key Salah</span>'
      : cfg.configured && cfg.enabled
        ? '<span class="badge badge-success">Aktif &amp; Terpasang</span>'
        : cfg.configured
          ? '<span class="badge badge-warning">Dinonaktifkan</span>'
          : '<span class="badge badge-neutral">Belum Dikonfigurasi</span>';

    bodyEl.innerHTML = `
      <div class="data-fade-in">
        <div class="flex-between mb-3">
          <div>
            <strong class="text-sm">Konfigurasi Google Gemini API (AI Studio)</strong>
            <div class="text-xs text-muted mt-2">
              Kunci disimpan eksklusif di <strong>Google Apps Script Properties</strong> (bukan Google Sheets/browser).
            </div>
          </div>
          ${badgeHtml}
        </div>

        ${isInvalidStored ? `
          <div class="auth-notice" role="alert">
            <strong>Perhatian:</strong> Nilai yang tersimpan saat ini (<code class="font-mono">${esc(cfg.masked_key)}</code>) bukan format Gemini API Key (kemungkinan <strong>Project ID</strong> <code>gen-lang-client-...</code>).
            Silakan ganti dengan <strong>API Key</strong> asli dari Google AI Studio yang diawali <code>AIza...</code> atau <code>AQ....</code>.
          </div>
        ` : ''}

        <div class="settings-guide-box mb-3">
          <strong>Panduan Singkat Aktivasi (2 Langkah):</strong>
          <ol>
            <li>Buka <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="link-btn">Google AI Studio — API Keys ↗</a> → klik <strong>Create API Key</strong> → salin kode pada kolom <strong>Key</strong> yang diawali <code>AIza...</code> atau <code>AQ....</code> <em>(bukan kolom Project <code>gen-lang-client-...</code>)</em>.</li>
            <li>Bila saat <em>Uji Koneksi</em> muncul pesan izin koneksi eksternal GAS, buka Editor Apps Script → <code>AiService.gs</code> → jalankan 1x fungsi <code>authorizeGeminiExternalRequest</code> → klik <strong>Allow</strong>.</li>
          </ol>
        </div>

        <form id="ai-config-form" novalidate>
          <div class="form-grid form-grid-2">
            <div class="field field-span-full">
              <label for="ai-api-key">Gemini API Key (format AIza... atau AQ....)</label>
              <div class="input-password-wrap">
                <input id="ai-api-key" name="api_key" type="password" class="input font-mono"
                  autocomplete="off" spellcheck="false"
                  placeholder="${cfg.configured ? 'Tersimpan (' + esc(cfg.masked_key) + ') — tempel API Key baru untuk mengganti' : 'Tempel Gemini API Key dari Google AI Studio (AIza... / AQ....)'}">
                <button type="button" id="btn-toggle-ai-key" class="btn-toggle-pw" aria-pressed="false">Tampil</button>
              </div>
              <span class="field-hint">
                ${cfg.configured
                  ? `Tersimpan saat ini: <strong class="font-mono">${esc(cfg.masked_key)}</strong>. Privasi klinis aktif: PII &amp; RME mentah pasien tidak pernah dikirim ke server AI.`
                  : 'Privasi klinis aktif: PII & RME mentah pasien tidak pernah dikirim ke server AI.'}
              </span>
            </div>

            <div class="field">
              <label for="ai-model">Model Gemini</label>
              <select id="ai-model" name="model" class="select">
                <option value="gemini-3.5-flash-lite" ${cfg.model === 'gemini-3.5-flash-lite' ? 'selected' : ''}>gemini-3.5-flash-lite (Rekomendasi — Cepat &amp; Hemat Kuota)</option>
                <option value="gemini-flash-latest" ${cfg.model === 'gemini-flash-latest' ? 'selected' : ''}>gemini-flash-latest (Otomatis Versi Flash Terbaru)</option>
                <option value="gemini-3.6-flash" ${cfg.model === 'gemini-3.6-flash' ? 'selected' : ''}>gemini-3.6-flash (Penalaran Lebih Mendalam)</option>
              </select>
            </div>

            <div class="field">
              <label>Status Asisten AI</label>
              <div class="settings-toggle-box">
                <label class="perm-check">
                  <input type="checkbox" id="ai-enabled" name="enabled" ${cfg.enabled ? 'checked' : ''}>
                  <span>Aktifkan Asisten AI untuk staf berizin</span>
                </label>
              </div>
            </div>
          </div>

          <div class="settings-action-bar mt-4">
            <div class="flex-gap">
              <button type="button" class="btn btn-soft btn-sm" id="btn-test-ai" ${cfg.configured ? '' : 'disabled'}>Uji Koneksi Gemini</button>
              ${cfg.configured ? '<button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-ai-key">Hapus API Key</button>' : ''}
            </div>
            <button type="submit" class="btn btn-primary" id="btn-save-ai">Simpan Pengaturan AI</button>
          </div>
        </form>
      </div>
    `;

    const aiForm = bodyEl.querySelector('#ai-config-form');
    const keyInput = bodyEl.querySelector('#ai-api-key');
    const toggleBtn = bodyEl.querySelector('#btn-toggle-ai-key');
    const saveAiBtn = bodyEl.querySelector('#btn-save-ai');
    const testBtn = bodyEl.querySelector('#btn-test-ai');
    const clearBtn = bodyEl.querySelector('#btn-clear-ai-key');

    toggleBtn?.addEventListener('click', () => {
      const show = keyInput.type === 'password';
      keyInput.type = show ? 'text' : 'password';
      toggleBtn.textContent = show ? 'Sembunyi' : 'Tampil';
      toggleBtn.setAttribute('aria-pressed', String(show));
    });

    aiForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(aiForm);
      setButtonLoading(saveAiBtn, true, 'Menyimpan...');
      try {
        const payload = {
          model: aiForm.model.value,
          enabled: bodyEl.querySelector('#ai-enabled').checked
        };
        const rawKey = keyInput.value.trim();
        if (rawKey) payload.api_key = rawKey;

        const res = await apiCall('ai.configUpdate', payload, { write: true });
        aiCfg = res.data;
        invalidateAiStatusCache();
        renderAiTab();
        toast('Pengaturan Asisten AI berhasil disimpan ke Script Properties.', 'success');
      } catch (err) {
        if (err.fields) showFieldErrors(aiForm, err.fields);
        toast(err.message, 'danger', 5500);
      } finally {
        setButtonLoading(saveAiBtn, false);
      }
    });

    testBtn?.addEventListener('click', async () => {
      setButtonLoading(testBtn, true, 'Menguji...');
      try {
        const res = await apiCall('ai.testConnection', {}, { noDedupe: true });
        const d = res.data || {};
        toast(`Koneksi Gemini berhasil! Model ${d.model} merespons dalam ${d.latency_ms} ms.`, 'success', 5000);
      } catch (err) {
        toast(err.message, 'danger', 6500);
      } finally {
        setButtonLoading(testBtn, false);
      }
    });

    clearBtn?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Hapus Gemini API Key',
        message: 'Hapus API Key Gemini dari Script Properties? Asisten AI tidak akan bisa menjawab sampai kunci baru dimasukkan.',
        confirmLabel: 'Ya, Hapus Kunci',
        danger: true
      });
      if (!ok) return;
      setButtonLoading(clearBtn, true, 'Menghapus...');
      try {
        const res = await apiCall('ai.configUpdate', { clear_api_key: true }, { write: true });
        aiCfg = res.data;
        invalidateAiStatusCache();
        renderAiTab();
        toast('Gemini API Key berhasil dihapus dari server.', 'success');
      } catch (err) {
        toast(err.message, 'danger');
        setButtonLoading(clearBtn, false);
      }
    });
  }

  function renderActiveTab() {
    syncTabButtons();
    if (activeTab === 'wa') renderWaTab();
    else if (activeTab === 'ai' && canManageAi) renderAiTab();
    else renderProfileTab();
  }

  container.querySelectorAll('[data-set-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.setTab;
      renderActiveTab();
    });
  });

  renderActiveTab();

  // Muat konfigurasi AI di latar (khusus OWNER)
  if (canManageAi) {
    apiCall('ai.configGet', {}, { background: true })
      .then((res) => {
        aiCfg = res && res.data ? res.data : null;
        if (activeTab === 'ai') renderAiTab();
      })
      .catch(() => {});
  }

  // Muat pengaturan umum (SWR)
  if (settingsData && !forceRefresh && storeIsFresh(cacheKey, 60000)) {
    return;
  }

  try {
    const res = await apiCall('settings.get', {}, settingsData ? { background: true } : {});
    const s = (res.data && res.data.settings) || {};
    const { changed } = storeSet(cacheKey, s);
    settingsData = s;
    if (!cached || forceRefresh || changed) {
      if (activeTab === 'profile' || activeTab === 'wa') {
        renderActiveTab();
      }
    }
  } catch (err) {
    if (!settingsData && (activeTab === 'profile' || activeTab === 'wa')) {
      bodyEl.innerHTML = `<div class="empty-state"><p class="empty-state-title">Gagal memuat pengaturan</p><p class="empty-state-desc">${esc(err.message)}</p></div>`;
    }
    toast(err.message, 'danger');
  }
}
