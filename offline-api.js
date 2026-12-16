(() => {
  const nativeFetch = window.fetch.bind(window);
  const BASE = new URL('./', document.baseURI).href;
  const NEW_LOGO = 'https://cdn.phototourl.com/member/2026-09-25-ade7794f-b531-4bab-ad0d-42fcf268714b.jpg';

  const metaCache = new Map();
  const chunkCache = new Map();
  const MAX_CACHED_CHUNKS = 3;

  async function resilientJsonFetch(url, retries = 3, timeoutMs = 18000) {
    let lastErr;
    for (let i = 0; i < retries; i++) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      try {
        const res = await nativeFetch(url, {
          cache: 'default',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch (err) {
        if (timer) clearTimeout(timer);
        lastErr = err;
        if (i < retries - 1) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
    }
    throw lastErr || new Error('Network error');
  }

  function loadMeta(fname) {
    if (metaCache.has(fname)) return metaCache.get(fname);
    const p = resilientJsonFetch(BASE + fname).catch((e) => {
      metaCache.delete(fname);
      throw e;
    });
    metaCache.set(fname, p);
    return p;
  }

  function loadChunk(cname) {
    if (chunkCache.has(cname)) {
      const p = chunkCache.get(cname);
      chunkCache.delete(cname);
      chunkCache.set(cname, p);
      return p;
    }
    const p = resilientJsonFetch(BASE + cname).catch((e) => {
      chunkCache.delete(cname);
      throw e;
    });
    chunkCache.set(cname, p);
    if (chunkCache.size > MAX_CACHED_CHUNKS) {
      const oldest = chunkCache.keys().next().value;
      chunkCache.delete(oldest);
    }
    return p;
  }

  function jsonResp(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  function extractArray(obj, key) {
    if (Array.isArray(obj)) return obj;
    if (key && obj && Array.isArray(obj[key])) return obj[key];
    for (const k of ['questions', 'packages', 'items', 'data', 'results']) {
      if (obj && Array.isArray(obj[k])) return obj[k];
    }
    return [];
  }

  function getItemId(x) {
    if (!x || typeof x !== 'object') return '';
    return String(x.id ?? x._id ?? x.slug ?? x.questionId ?? x.qid ?? x.packageId ?? x.pkgId ?? '');
  }

  function itemMatchesQuery(item, q) {
    if (!q) return true;
    const s = q.toLowerCase();
    for (const k of ['title', 'name', 'exam', 'category', 'description', 'section', 'subject', 'sectionName', 'subjectName', 'packageTitle', 'packageName', 'testTitle', 'en', 'hi', 'question', 'questionEn', 'questionHi', 'text', 'textEn', 'textHi', 'solution', 'explanation']) {
      const v = item[k];
      if (typeof v === 'string' && v.toLowerCase().includes(s)) return true;
      if (v && typeof v === 'object') {
        if (typeof v.en === 'string' && v.en.toLowerCase().includes(s)) return true;
        if (typeof v.hi === 'string' && v.hi.toLowerCase().includes(s)) return true;
        if (typeof v.text === 'string' && v.text.toLowerCase().includes(s)) return true;
      }
    }
    return false;
  }

  function itemMatchesPkg(item, pkg) {
    if (!pkg || pkg === 'all') return true;
    const p = String(pkg);
    return (
      String(item.packageId ?? '') === p ||
      String(item.pkgId ?? '') === p ||
      String(item.pkg ?? '') === p ||
      String(item.batchId ?? '') === p ||
      String(item.packageSlug ?? '') === p
    );
  }

  function itemMatchesSection(item, sec) {
    if (!sec || sec === 'all') return true;
    const s = sec.toLowerCase();
    const val = String(item.section || item.subject || item.sectionName || item.subjectName || '').toLowerCase();
    return val === s || val.includes(s);
  }

  function sortPackages(arr, sort) {
    if (!sort || sort === 'default') return arr;
    const list = [...arr];
    const num = (x, keys) => {
      for (const k of keys) if (typeof x[k] === 'number') return x[k];
      return 0;
    };
    const str = (x) => String(x.title || x.name || '').toLowerCase();
    if (sort.includes('name') || sort === 'az' || sort === 'title') {
      list.sort((a, b) => str(a).localeCompare(str(b)));
    } else if (sort === 'za') {
      list.sort((a, b) => str(b).localeCompare(str(a)));
    } else if (sort.includes('question')) {
      list.sort((a, b) => num(b, ['questionCount', 'questionsCount', 'totalQuestions']) - num(a, ['questionCount', 'questionsCount', 'totalQuestions']));
    } else if (sort.includes('test')) {
      list.sort((a, b) => num(b, ['testCount', 'testsCount', 'totalTests']) - num(a, ['testCount', 'testsCount', 'totalTests']));
    }
    return list;
  }

  async function handleProxy(pathname, searchParams) {
    if (pathname === '/api/proxy/media') {
      const target = searchParams.get('url');
      if (target && !target.includes('1790267464720.png')) {
        try {
          const r = await nativeFetch(target);
          if (r.ok) return r;
        } catch {}
      }
      return nativeFetch(NEW_LOGO);
    }

    const schema = await loadMeta('schema.json').catch(() => ({}));

    if (pathname === '/api/proxy/packages') {
      const raw = await loadMeta('packages.json');
      const q = (searchParams.get('q') || '').trim();
      const sort = (searchParams.get('sort') || '').trim();
      let list = extractArray(raw, schema.packagesArrayKey);
      if (q) list = list.filter((x) => itemMatchesQuery(x, q));
      if (sort) list = sortPackages(list, sort);
      if (Array.isArray(raw)) return jsonResp(list);
      const out = { ...raw };
      const k = schema.packagesArrayKey || 'packages';
      out[k] = list;
      if ('filteredCount' in out) out.filteredCount = list.length;
      return jsonResp(out);
    }

    if (pathname.startsWith('/api/proxy/packages/')) {
      const pkgId = decodeURIComponent(pathname.slice('/api/proxy/packages/'.length));
      const pmap = await loadMeta('pkg_chunk_map.json');
      const cname = pmap[pkgId];
      if (!cname) return jsonResp({ error: 'NOT_FOUND', status: 404, message: 'Package not found.' }, 404);
      const pchunk = await loadChunk(cname);
      const pdata = pchunk[pkgId];
      if (!pdata) return jsonResp({ error: 'NOT_FOUND', status: 404, message: 'Package missing.' }, 404);

      const q = (searchParams.get('q') || '').trim();
      const qPage = Math.max(1, parseInt(searchParams.get('qPage') || '1', 10) || 1);
      const qLimit = Math.max(1, parseInt(searchParams.get('qLimit') || '20', 10) || 20);
      const qKey = schema.pkgDetailQuestionsKey;

      if (qKey && pdata && Array.isArray(pdata[qKey]) && (q || qPage > 1 || searchParams.has('qLimit'))) {
        try {
          const qPkgMap = await loadMeta('q_pkg_map.json');
          const files = qPkgMap[pkgId] || [];
          if (files.length > 0) {
            const matched = [];
            for (const cf of files) {
              const arr = await loadChunk(cf);
              for (const item of arr) {
                if (itemMatchesPkg(item, pkgId) && itemMatchesQuery(item, q)) matched.push(item);
              }
            }
            const totalQ = matched.length;
            const totalP = Math.max(1, Math.ceil(totalQ / qLimit));
            const start = (qPage - 1) * qLimit;
            const out = { ...pdata };
            out[qKey] = matched.slice(start, start + qLimit);
            if ('qPage' in out) out.qPage = qPage;
            if ('qLimit' in out) out.qLimit = qLimit;
            if ('qTotal' in out) out.qTotal = totalQ;
            if ('qTotalPages' in out) out.qTotalPages = totalP;
            if ('totalQuestions' in out) out.totalQuestions = totalQ;
            if ('pagination' in out && out.pagination && typeof out.pagination === 'object') {
              out.pagination = { ...out.pagination, page: qPage, limit: qLimit, total: totalQ, totalPages: totalP };
            }
            return jsonResp(out);
          }
        } catch {}
      }
      return jsonResp(pdata);
    }

    if (pathname.startsWith('/api/proxy/tests/')) {
      const testId = decodeURIComponent(pathname.slice('/api/proxy/tests/'.length));
      const tmap = await loadMeta('test_chunk_map.json');
      const cname = tmap[testId];
      if (!cname) return jsonResp({ error: 'NOT_FOUND', status: 404, message: 'Test not found.' }, 404);
      const tchunk = await loadChunk(cname);
      const tdata = tchunk[testId];
      if (!tdata) return jsonResp({ error: 'NOT_FOUND', status: 404, message: 'Test missing in chunk.' }, 404);
      return jsonResp(tdata);
    }

    if (pathname === '/api/proxy/questions') {
      const qMeta = await loadMeta('q_meta.json');
      const qKey = schema.questionsArrayKey || 'questions';
      const idsParam = (searchParams.get('ids') || '').trim();
      const q = (searchParams.get('q') || '').trim();
      const pkg = (searchParams.get('pkg') || '').trim();
      const section = (searchParams.get('section') || '').trim();
      const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20);

      const buildResp = (items, total) => {
        const totalPages = Math.max(1, Math.ceil(total / limit));
        if (schema.questionsIsArray) return jsonResp(items);
        const out = { ...(qMeta.sampleEnvelope || {}) };
        out[qKey] = items;
        out.page = page;
        out.limit = limit;
        out.totalPages = totalPages;
        if ('total' in out) out.total = total;
        if ('totalQuestions' in out) out.totalQuestions = total;
        if ('totalItems' in out) out.totalItems = total;
        if ('pagination' in out && out.pagination && typeof out.pagination === 'object') {
          out.pagination = { ...out.pagination, page, limit, total, totalPages };
        }
        return jsonResp(out);
      };

      if (idsParam) {
        const reqIds = idsParam.split(',').map((s) => s.trim()).filter(Boolean);
        const qIdMap = await loadMeta('q_id_map.json');
        const needed = [...new Set(reqIds.map((id) => qIdMap[id]).filter(Boolean))];
        const byId = new Map();
        for (const fn of needed) {
          const arr = await loadChunk(fn);
          for (const item of arr) byId.set(getItemId(item), item);
        }
        const outItems = reqIds.map((id) => byId.get(id)).filter(Boolean);
        return buildResp(outItems, outItems.length);
      }

      if (!q && (!pkg || pkg === 'all') && (!section || section === 'all')) {
        const chunks = qMeta.chunks || [];
        const startIdx = (page - 1) * limit;
        const endIdx = startIdx + limit;
        let offset = 0;
        const outItems = [];
        for (const ch of chunks) {
          const chEnd = offset + ch.count;
          if (chEnd > startIdx && offset < endIdx) {
            const arr = await loadChunk(ch.file);
            const from = Math.max(0, startIdx - offset);
            const to = Math.min(arr.length, endIdx - offset);
            for (let i = from; i < to; i++) outItems.push(arr[i]);
          }
          offset = chEnd;
          if (offset >= endIdx) break;
        }
        return buildResp(outItems, qMeta.totalQuestions || offset);
      }

      let candidateFiles = (qMeta.chunks || []).map((c) => c.file);
      if (pkg && pkg !== 'all') {
        const pkgMap = await loadMeta('q_pkg_map.json').catch(() => ({}));
        if (pkgMap[pkg] && pkgMap[pkg].length > 0) candidateFiles = pkgMap[pkg];
      }

      const matched = [];
      for (const fn of candidateFiles) {
        const arr = await loadChunk(fn);
        for (const item of arr) {
          if (itemMatchesPkg(item, pkg) && itemMatchesSection(item, section) && itemMatchesQuery(item, q)) {
            matched.push(item);
          }
        }
      }
      const start = (page - 1) * limit;
      return buildResp(matched.slice(start, start + limit), matched.length);
    }

    return jsonResp({ error: 'NOT_FOUND', status: 404, message: 'Route not found: ' + pathname }, 404);
  }

  window.fetch = async function (resource, init) {
    try {
      const req = resource instanceof Request ? resource : null;
      const rawUrl = req ? req.url : String(resource);
      const urlObj = new URL(rawUrl, window.location.href);
      if (urlObj.pathname.startsWith('/api/proxy/')) {
        return await handleProxy(urlObj.pathname, urlObj.searchParams);
      }
    } catch (err) {
      console.error('[offline-api]', err);
      return jsonResp({ error: 'OFFLINE_ERROR', status: 500, message: String(err) }, 500);
    }
    return nativeFetch(resource, init);
  };

  loadMeta('packages.json').catch(() => {});
})();
