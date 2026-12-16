/* store.js — 持久化：IndexedDB 故事数据 + localStorage 偏好 + 导入导出 */

const Store = (() => {
  const DB_NAME = 'story_weaver';
  const DB_VER = 1;
  const PREF_KEY = 'sw_prefs';

  let db = null;

  /* ---------- IndexedDB 打开 ---------- */
  function openDB() {
    return new Promise((resolve, reject) => {
      if (db) return resolve(db);
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains('stories')) {
          d.createObjectStore('stories', { keyPath: 'id' });
        }
        if (!d.objectStoreNames.contains('nodes')) {
          const ns = d.createObjectStore('nodes', { keyPath: 'id' });
          ns.createIndex('storyId', 'storyId', { unique: false });
        }
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(storeName, mode = 'readonly') {
    return openDB().then((d) => d.transaction(storeName, mode).objectStore(storeName));
  }

  function idbReq(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  /* ---------- Story ---------- */
  async function saveStory(story) {
    story.updatedAt = Date.now();
    const s = await tx('stories', 'readwrite');
    await idbReq(s.put(story));
    return story;
  }
  async function getStory(id) {
    const s = await tx('stories');
    return idbReq(s.get(id));
  }
  async function listStories() {
    const s = await tx('stories');
    const all = await idbReq(s.getAll());
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async function deleteStory(id) {
    const s = await tx('stories', 'readwrite');
    await idbReq(s.delete(id));
    const n = await tx('nodes', 'readwrite');
    const idx = n.index('storyId');
    const keys = await idbReq(idx.getAllKeys(id));
    for (const k of keys) await idbReq(n.delete(k));
  }

  /* ---------- Node ---------- */
  async function saveNode(node) {
    const s = await tx('nodes', 'readwrite');
    await idbReq(s.put(node));
    return node;
  }
  async function getNode(id) {
    const s = await tx('nodes');
    return idbReq(s.get(id));
  }
  async function getNodesByStory(storyId) {
    const s = await tx('nodes');
    const idx = s.index('storyId');
    return idbReq(idx.getAll(storyId));
  }
  async function deleteNode(id) {
    const s = await tx('nodes', 'readwrite');
    await idbReq(s.delete(id));
  }

  /* ---------- 偏好（localStorage） ---------- */
  function getPrefs() {
    try {
      return JSON.parse(localStorage.getItem(PREF_KEY)) || {};
    } catch (_) {
      return {};
    }
  }
  function setPrefs(patch) {
    const next = { ...getPrefs(), ...patch };
    localStorage.setItem(PREF_KEY, JSON.stringify(next));
    return next;
  }

  /* ---------- 工具：生成 id ---------- */
  function uid(prefix = 'n') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  /* ---------- 状态卡默认结构 ---------- */
  function emptyStateCard() {
    return {
      characters: [],   // {id,name,role,traits,relation,knows,status,locked}
      world: { time: '', place: '', events: [] }, // events: [{id,text,nodeId,locked}]
      foreshadowing: [], // {id,text,nodeId,resolved,locked}
      styleNote: '',     // 文风约定
    };
  }

  /* ---------- 导出：Markdown（内嵌 JSON 块） ---------- */
  async function exportMarkdown(storyId) {
    const story = await getStory(storyId);
    if (!story) throw new Error('故事不存在');
    const nodes = await getNodesByStory(storyId);
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));

    // 主路径：从 mainPathId 回溯到根，再反转
    const mainPath = [];
    let cur = byId[story.mainPathId];
    while (cur) {
      mainPath.unshift(cur);
      cur = cur.parentId ? byId[cur.parentId] : null;
    }

    const mainSet = new Set(mainPath.map((n) => n.id));
    const sideBranches = nodes.filter((n) => !mainSet.has(n.id));

    const lines = [];
    lines.push('---');
    lines.push(`title: ${JSON.stringify(story.title || '')}`);
    lines.push(`createdAt: ${new Date(story.createdAt).toISOString()}`);
    lines.push(`updatedAt: ${new Date(story.updatedAt).toISOString()}`);
    lines.push(`wordCount: ${mainPath.reduce((a, n) => a + (n.editedContent || n.content || '').length, 0)}`);
    lines.push('---');
    lines.push('');
    lines.push(`# ${story.title || '未命名故事'}`);
    lines.push('');
    if (story.premise) {
      lines.push(`> ${story.premise.core || ''}`);
      lines.push('');
    }
    for (const n of mainPath) {
      lines.push(n.editedContent || n.content || '');
      lines.push('');
    }

    if (sideBranches.length) {
      lines.push('---');
      lines.push('');
      lines.push('## 未选择的分支');
      lines.push('');
      for (const n of sideBranches) {
        lines.push(`### 分支 ${n.id}`);
        lines.push('');
        lines.push(n.editedContent || n.content || '');
        lines.push('');
      }
    }

    // 内嵌完整数据，供导入还原
    const payload = {
      version: 1,
      story,
      nodes,
    };
    lines.push('<!-- STORY_DATA');
    lines.push(JSON.stringify(payload));
    lines.push('STORY_DATA -->');

    return lines.join('\n');
  }

  /* ---------- 导出：JSON 完整项目 ---------- */
  async function exportJSON(storyId) {
    const story = await getStory(storyId);
    if (!story) throw new Error('故事不存在');
    const nodes = await getNodesByStory(storyId);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      story,
      nodes,
      prefs: getPrefs(),
    };
  }

  /* ---------- 导入：自动识别 JSON / Markdown ---------- */
  async function importFile(text, filename = '') {
    const isJson = filename.endsWith('.json') || text.trim().startsWith('{');
    if (isJson) {
      return importJSON(JSON.parse(text));
    }
    return importMarkdown(text);
  }

  async function importJSON(data) {
    if (!data.story || !data.nodes) throw new Error('JSON 结构不完整');
    const story = { ...data.story };
    const nodes = data.nodes.map((n) => ({ ...n }));

    // 冲突处理：id 已存在则生成新 id
    const existingStories = await listStories();
    const existingIds = new Set(existingStories.map((s) => s.id));
    let remap = {};
    if (existingIds.has(story.id)) {
      const newStoryId = uid('s');
      remap[story.id] = newStoryId;
      story.id = newStoryId;
      story.title = (story.title || '未命名') + '（导入副本）';
    }
    const existingNodes = await getNodesByStory(story.id);
    const existingNodeIds = new Set(existingNodes.map((n) => n.id));
    for (const n of nodes) {
      if (existingNodeIds.has(n.id)) {
        const newId = uid('n');
        remap[n.id] = newId;
        n.id = newId;
      }
      n.storyId = story.id;
    }
    // 修正 parentId / mainPathId 映射
    for (const n of nodes) {
      if (n.parentId && remap[n.parentId]) n.parentId = remap[n.parentId];
    }
    if (story.mainPathId && remap[story.mainPathId]) {
      story.mainPathId = remap[story.mainPathId];
    }

    await saveStory(story);
    for (const n of nodes) await saveNode(n);
    return story;
  }

  async function importMarkdown(text) {
    // 优先找 STORY_DATA 注释块
    const m = text.match(/<!--\s*STORY_DATA\s*([\s\S]*?)\s*STORY_DATA\s*-->/);
    if (m) {
      try {
        const data = JSON.parse(m[1]);
        return importJSON(data);
      } catch (_) {
        /* 落回纯文本解析 */
      }
    }
    // 纯文本兜底：只还原单线正文
    const body = text
      .replace(/^---[\s\S]*?---\s*/, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();
    const titleMatch = body.match(/^#\s+(.+)$/m);
    const title = titleMatch ? titleMatch[1].trim() : '导入的故事';
    const content = body.replace(/^#\s+.+$/m, '').trim();

    const story = {
      id: uid('s'),
      title,
      premise: {},
      stateCard: emptyStateCard(),
      style: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mainPathId: null,
    };
    const node = {
      id: uid('n'),
      storyId: story.id,
      parentId: null,
      content,
      editedContent: null,
      authorType: 'user',
      choiceMeta: null,
      versions: [],
      createdAt: Date.now(),
    };
    story.mainPathId = node.id;
    await saveStory(story);
    await saveNode(node);
    return story;
  }

  return {
    openDB,
    saveStory, getStory, listStories, deleteStory,
    saveNode, getNode, getNodesByStory, deleteNode,
    getPrefs, setPrefs,
    uid, emptyStateCard,
    exportMarkdown, exportJSON,
    importFile, importJSON, importMarkdown,
  };
})();