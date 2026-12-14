class UpYT {
  constructor(opts = {}) {
    this.baseUrl = opts.baseUrl || 'http://localhost:3000';
    this.apiKey = opts.apiKey || '';
    this.sessionToken = opts.sessionToken || '';
  }

  async _request(method, path, body = null) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.sessionToken) headers.Authorization = `Bearer ${this.sessionToken}`;
    else if (this.apiKey) headers['X-API-Key'] = this.apiKey;
    const res = await fetch(this.baseUrl + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || data.error || 'Request gagal');
    return data;
  }

  async _requestForm(path, formData) {
    const headers = {};
    if (this.sessionToken) headers.Authorization = `Bearer ${this.sessionToken}`;
    else if (this.apiKey) headers['X-API-Key'] = this.apiKey;
    const res = await fetch(this.baseUrl + path, { method: 'POST', headers, body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || data.error || 'Request gagal');
    return data;
  }

  // ===== Tasks =====
  async listTasks(status = '') {
    const qs = status ? `?status=${status}` : '';
    return this._request('GET', `/api/tasks${qs}`);
  }

  async getTask(id) {
    return await this._request('GET', `/api/tasks/${id}`);
  }

  async startTask(id) {
    return await this._request('POST', `/api/tasks/${id}/start`);
  }

  async importUrl(url, opts = {}) {
    return await this._request('POST', '/api/tasks/import-url', { url, ...opts });
  }

  async importVideo(file, opts = {}) {
    const fd = new FormData();
    fd.append('videos', file);
    if (opts.channel_id) fd.append('channel_id', opts.channel_id);
    if (opts.mode) fd.append('mode', opts.mode);
    if (opts.render_options) fd.append('render_options', JSON.stringify(opts.render_options));
    return await this._requestForm('/api/tasks/import', fd);
  }

  async getStats() {
    return await this._request('GET', '/api/tasks/stats/summary');
  }

  async waitUntilDone(id, interval = 3000, timeout = 300000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const task = await this.getTask(id);
      if (task.status === 'completed') return task;
      if (task.status === 'failed') throw new Error(`Task gagal: ${task.error}`);
      await new Promise(r => setTimeout(r, interval));
    }
    throw new Error('Timeout menunggu task selesai');
  }

  // ===== Shorts =====
  async createShorts(url, opts = {}) {
    return await this._request('POST', '/api/shorts/create', { url, ...opts });
  }

  async previewShorts(url, language = 'id') {
    return await this._request('POST', '/api/shorts/preview', { url, language });
  }

  // ===== API Keys =====
  // These methods require a client configured with sessionToken, not apiKey.
  async listApiKeys() {
    return await this._request('GET', '/api/apikeys');
  }

  async generateApiKey(name, scopes = 'all') {
    return await this._request('POST', '/api/apikeys', { name, scopes });
  }

  async revokeApiKey(id) {
    return await this._request('DELETE', `/api/apikeys/${id}`);
  }

  // ===== Webhooks =====
  async listWebhooks() {
    return await this._request('GET', '/api/webhooks');
  }

  async createWebhook(name, url, events) {
    return await this._request('POST', '/api/webhooks', { name, url, events });
  }

  async deleteWebhook(id) {
    return await this._request('DELETE', `/api/webhooks/${id}`);
  }
}

if (typeof module !== 'undefined') module.exports = UpYT;
