/* app.js — 交互主逻辑 */

(() => {
  /* ================= 状态 ================= */
  const state = {
    story: null,
    nodes: [],
    currentParentId: null,
    pendingBranch: null, // {axis, left, right, intent, wordCount}
    generating: false,
  };

  /* ================= DOM ================= */
  const $ = (id) => document.getElementById(id);
  const el = {
    keyModal: $('keyModal'), keyInput: $('keyInput'), keySaveBtn: $('keySaveBtn'), keyError: $('keyError'),
    premiseModal: $('premiseModal'),
    pTitle: $('pTitle'), pCore: $('pCore'), pActs: $('pActs'), pChars: $('pChars'), pTone: $('pTone'),
    premiseRetryBtn: $('premiseRetryBtn'), premiseConfirmBtn: $('premiseConfirmBtn'),
    sidebar: $('sidebar'), storyTree: $('storyTree'), newStoryBtn: $('newStoryBtn'),
    exportMdBtn: $('exportMdBtn'), exportJsonBtn: $('exportJsonBtn'), importFile: $('importFile'),
    emptyState: $('emptyState'), keywordInput: $('keywordInput'), keywordGoBtn: $('keywordGoBtn'),
    keywordSamples: $('keywordSamples'),
    storyStream: $('storyStream'), branchArea: $('branchArea'), branchAxis: $('branchAxis'),
    branchCards: $('branchCards'),
    memoryDrawer: $('memoryDrawer'), memoryCloseBtn: $('memoryCloseBtn'), memoryOpenBtn: $('memoryOpenBtn'),
    memCharacters: $('memCharacters'), memWorld: $('memWorld'), memForeshadow: $('memForeshadow'),
    memStyle: $('memStyle'), addCharBtn: $('addCharBtn'),
    composer: $('composer'), wordCountInput: $('wordCountInput'), singleBranchToggle: $('singleBranchToggle'),
    intentInput: $('intentInput'), intentSendBtn: $('intentSendBtn'), composerHints: $('composerHints'),
    toast: $('toast'),
  };

  /* ================= 工具 ================= */
  let toastTimer = null;
  function toast(msg, ms = 2200) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), ms);
  }

  function escapeHtml(s) {
    return (s || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function getPrefs() { return Store.getPrefs(); }

  /* ================= API Key ================= */
  function ensureKey() {
    if (DS.hasKey()) return true;
    el.keyModal.classList.remove('hidden');
    return false;
  }
  el.keySaveBtn.addEventListener('click', () => {
    const k = el.keyInput.value.trim();
    if (!k) { el.keyError.textContent = '请输入 API Key'; el.keyError.classList.remove('hidden'); return; }
    DS.setKey(k);
    el.keyModal.classList.add('hidden');
    el.keyError.classList.add('hidden');
    toast('API Key 已保存');
  });

  /* ================= 偏好初始化 ================= */
  function loadPrefsToUI() {
    const p = getPrefs();
    if (p.wordCount) el.wordCountInput.value = p.wordCount;
    el.singleBranchToggle.checked = !!p.singleBranch;
  }
  el.wordCountInput.addEventListener('change', () => {
    const v = Math.max(300, Math.min(2000, parseInt(el.wordCountInput.value) || 800));
    el.wordCountInput.value = v;
    Store.setPrefs({ wordCount: v });
  });
  el.singleBranchToggle.addEventListener('change', () => {
    Store.setPrefs({ singleBranch: el.singleBranchToggle.checked });
  });

  /* ================= 关键词示例 ================= */
  const SAMPLES = [
    '雨夜、旧书店、一封没寄出的信',
    '末班地铁、陌生人、一个错误的名字',
    '海边小镇、失踪的灯塔看守人',
    '深夜食堂、最后一位客人、旧照片',
  ];
  function renderSamples() {
    el.keywordSamples.innerHTML = SAMPLES.map((s) =>
      `<span class="hint-chip" data-kw="${escapeHtml(s)}">${escapeHtml(s)}</span>`
    ).join('');
    el.keywordSamples.querySelectorAll('.hint-chip').forEach((c) => {
      c.addEventListener('click', () => {
        el.keywordInput.value = c.dataset.kw;
      });
    });
  }

  /* ================= 梗概生成 ================= */
  let currentPremise = null;

  async function generatePremise(keywords) {
    if (!ensureKey()) return;
    el.keywordGoBtn.disabled = true;
    el.keywordGoBtn.textContent = '生成中…';
    try {
      const sys = `你是一个故事策划。根据用户给的关键词，输出一个故事梗概。只输出 JSON，不要任何解释。JSON 结构：
{"title":"标题","core":"一句话核心","acts":"三幕走向，用换行分隔三段","characters":"主要角色，每行一个：姓名｜身份｜性格关键词","tone":"基调，如：克制、悬疑、温情"}`;
      const user = `关键词：${keywords}`;
      const data = await DS.chatJSON([
        { role: 'system', content: sys },
        { role: 'user', content: user },
      ], { temperature: 1.0 });
      currentPremise = data;
      fillPremiseModal(data);
      el.premiseModal.classList.remove('hidden');
    } catch (e) {
      toast(e.message || '生成梗概失败');
    } finally {
      el.keywordGoBtn.disabled = false;
      el.keywordGoBtn.textContent = '生成梗概';
    }
  }

  function fillPremiseModal(d) {
    el.pTitle.value = d.title || '';
    el.pCore.value = d.core || '';
    el.pActs.value = d.acts || '';
    el.pChars.value = d.characters || '';
    el.pTone.value = d.tone || '';
  }

  el.keywordGoBtn.addEventListener('click', () => {
    const kw = el.keywordInput.value.trim();
    if (!kw) { toast('先输入几个关键词'); return; }
    generatePremise(kw);
  });
  el.keywordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') el.keywordGoBtn.click();
  });
  el.premiseRetryBtn.addEventListener('click', () => {
    const kw = el.keywordInput.value.trim();
    generatePremise(kw);
  });

  /* ================= 确认梗概 → 第一章 ================= */
  el.premiseConfirmBtn.addEventListener('click', async () => {
    const premise = {
      title: el.pTitle.value.trim() || '未命名故事',
      core: el.pCore.value.trim(),
      acts: el.pActs.value.trim(),
      characters: el.pChars.value.trim(),
      tone: el.pTone.value.trim(),
    };
    el.premiseModal.classList.add('hidden');
    await createStoryAndFirstChapter(premise);
  });

  async function createStoryAndFirstChapter(premise) {
    const wordCount = parseInt(el.wordCountInput.value) || 1500;
    const story = {
      id: Store.uid('s'),
      title: premise.title,
      premise,
      stateCard: Store.emptyStateCard(),
      style: { tone: premise.tone },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mainPathId: null,
    };
    await Store.saveStory(story);
    state.story = story;
    state.nodes = [];

    // 切换到正文视图
    el.emptyState.classList.add('hidden');
    el.storyStream.classList.remove('hidden');
    renderStoryStream();
    renderStoryTree();

    // 生成第一章
    const node = await generateFirstChapter(story, premise, wordCount);
    if (node) {
      state.nodes.push(node);
      story.mainPathId = node.id;
      state.currentParentId = node.id;
      await Store.saveNode(node);
      await Store.saveStory(story);
      renderStoryStream();
      renderStoryTree();
      await updateStateCardAfterNode(story, node);
    }
  }

  async function generateFirstChapter(story, premise, wordCount) {
    const sys = `你是一个小说家。根据梗概写出第一章，约 ${wordCount} 字。用中文，第三人称，文风克制有质感，有具体场景和细节，不要总结式叙述。只输出正文，不要标题和解释。`;
    const user = `标题：${premise.title}
核心：${premise.core}
三幕走向：${premise.acts}
主要角色：${premise.characters}
基调：${premise.tone}`;

    const node = {
      id: Store.uid('n'),
      storyId: story.id,
      parentId: null,
      content: '',
      editedContent: null,
      authorType: 'ai',
      choiceMeta: null,
      versions: [],
      createdAt: Date.now(),
    };

    // 先插入占位节点渲染，再流式填充
    state.nodes.push(node);
    renderStoryStream();
    const nodeEl = document.querySelector(`[data-node-id="${node.id}"] .node-text`);
    try {
      const full = await DS.chatStream(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        (_d, fullText) => { if (nodeEl) nodeEl.textContent = fullText; },
        { temperature: 0.9 }
      );
      node.content = full;
      return node;
    } catch (e) {
      toast(e.message || '第一章生成失败');
      // 移除失败节点
      state.nodes = state.nodes.filter((n) => n.id !== node.id);
      renderStoryStream();
      return null;
    }
  }

  /* ================= 渲染正文流 ================= */
  function getMainPath() {
    if (!state.story) return [];
    const byId = Object.fromEntries(state.nodes.map((n) => [n.id, n]));
    const path = [];
    let cur = byId[state.story.mainPathId];
    while (cur) {
      path.unshift(cur);
      cur = cur.parentId ? byId[cur.parentId] : null;
    }
    return path;
  }

  function renderStoryStream() {
    if (!state.story) return;
    const path = getMainPath();
    const html = [];
    html.push(`<h1 class="story-title">${escapeHtml(state.story.title || '未命名故事')}</h1>`);
    if (state.story.premise?.core) {
      html.push(`<p class="story-premise">${escapeHtml(state.story.premise.core)}</p>`);
    }
    for (const n of path) {
      const text = n.editedContent || n.content || '';
      html.push(`
        <article class="story-node" data-node-id="${n.id}">
          <button class="btn-ghost small node-edit-btn" data-edit="${n.id}">编辑</button>
          <div class="node-text">${escapeHtml(text)}</div>
          <div class="node-meta">
            <span>${n.authorType === 'ai' ? 'AI' : '我'}</span>
            ${n.editedContent ? '<span>· 已编辑</span>' : ''}
            <span>· ${text.length} 字</span>
          </div>
        </article>
      `);
    }
    el.storyStream.innerHTML = html.join('');
    // 绑定编辑
    el.storyStream.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => enterEdit(btn.dataset.edit));
    });
    // 滚动到底
    const main = document.querySelector('.main-area');
    main.scrollTop = main.scrollHeight;
  }

  function enterEdit(nodeId) {
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const nodeEl = document.querySelector(`[data-node-id="${nodeId}"]`);
    const textEl = nodeEl.querySelector('.node-text');
    const current = node.editedContent || node.content || '';
    const ta = document.createElement('textarea');
    ta.className = 'node-textarea';
    ta.value = current;
    textEl.replaceWith(ta);
    ta.focus();

    const editBtn = nodeEl.querySelector('.node-edit-btn');
    editBtn.textContent = '保存';
    editBtn.onclick = async () => {
      const newText = ta.value.trim();
      if (!newText) { toast('内容不能为空'); return; }
      node.versions = node.versions || [];
      node.versions.push({ content: node.editedContent || node.content, at: Date.now() });
      node.editedContent = newText;
      await Store.saveNode(node);
      renderStoryStream();
      await updateStateCardAfterNode(state.story, node, true);
      toast('已保存');
    };
  }

  /* ================= 故事树 ================= */
  function renderStoryTree() {
    if (!state.story) { el.storyTree.innerHTML = ''; return; }
    const byId = Object.fromEntries(state.nodes.map((n) => [n.id, n]));
    const children = {};
    for (const n of state.nodes) {
      const p = n.parentId || '__root__';
      (children[p] = children[p] || []).push(n);
    }
    const mainPathIds = new Set(getMainPath().map((n) => n.id));

    function renderBranch(parentId, depth) {
      const list = (children[parentId] || []).sort((a, b) => a.createdAt - b.createdAt);
      return list.map((n) => {
        const isMain = mainPathIds.has(n.id);
        const text = (n.editedContent || n.content || '').slice(0, 28).replace(/\s+/g, ' ');
        const label = n.choiceMeta?.chosenLabel ? `【${n.choiceMeta.chosenLabel}】` : '';
        return `
          <div class="tree-item ${isMain ? 'main' : 'side'}" data-tree-node="${n.id}" style="padding-left:${depth * 14 + 8}px">
            <span class="tree-label">${escapeHtml(label)}${escapeHtml(text)}…</span>
          </div>
          ${renderBranch(n.id, depth + 1)}
        `;
      }).join('');
    }

    el.storyTree.innerHTML = `
      <div class="tree-item root">${escapeHtml(state.story.title || '未命名故事')}</div>
      ${renderBranch('__root__', 1)}
    `;
    el.storyTree.querySelectorAll('[data-tree-node]').forEach((item) => {
      item.addEventListener('click', () => jumpToNode(item.dataset.treeNode));
    });
  }

  async function jumpToNode(nodeId) {
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const mainPathIds = new Set(getMainPath().map((n) => n.id));
    if (!mainPathIds.has(nodeId)) {
      const ok = confirm('这是一条旁支，切过去会把当前主路径的后续折叠保存。确定切换？');
      if (!ok) return;
      state.story.mainPathId = nodeId;
      await Store.saveStory(state.story);
    }
    state.currentParentId = nodeId;
    renderStoryStream();
    renderStoryTree();
  }

  /* ================= 状态卡更新 ================= */
  async function updateStateCardAfterNode(story, node, isEdit = false) {
    const text = node.editedContent || node.content || '';
    if (!text) return;
    const card = story.stateCard || Store.emptyStateCard();
    const lockedSummary = {
      characters: card.characters.filter((c) => c.locked).map((c) => ({ id: c.id, name: c.name, status: c.status })),
      events: card.world.events.filter((e) => e.locked).map((e) => e.text),
      foreshadowing: card.foreshadowing.filter((f) => f.locked).map((f) => f.text),
    };
    const sys = `你是故事档案管理员。根据最新正文，增量更新故事状态卡。只输出 JSON，不要解释。
当前状态卡：${JSON.stringify(card)}
已锁定条目（不要修改这些条目）：${JSON.stringify(lockedSummary)}
输出 JSON 结构：
{"characters":[{"id":"已有id或新id","name":"","role":"","traits":"","relation":"","knows":"","status":""}],"world":{"time":"","place":"","events":[{"id":"","text":"","nodeId":"${node.id}"}]},"foreshadowing":[{"id":"","text":"","nodeId":"${node.id}","resolved":false}],"styleNote":""}
规则：只输出完整的新状态卡，保留未变条目；锁定条目原样保留；新增条目补 id。`;
    try {
      const newCard = await DS.chatJSON([
        { role: 'system', content: sys },
        { role: 'user', content: `最新正文：\n${text}` },
      ], { temperature: 0.3 });
      // 保留锁定条目的原值
      const merged = mergeLocked(card, newCard);
      story.stateCard = merged;
      await Store.saveStory(story);
      renderMemoryDrawer();
    } catch (e) {
      console.warn('状态卡更新失败', e);
    }
  }

  function mergeLocked(oldCard, newCard) {
    const result = { ...newCard };
    // 角色：锁定条目用旧值
    const oldChars = Object.fromEntries((oldCard.characters || []).map((c) => [c.id, c]));
    result.characters = (newCard.characters || []).map((c) => {
      const old = oldChars[c.id];
      if (old && old.locked) return { ...c, ...old };
      return { ...c, locked: old?.locked || false };
    });
    // 事件
    const oldEvents = Object.fromEntries((oldCard.world?.events || []).map((e) => [e.id, e]));
    result.world = result.world || { time: '', place: '', events: [] };
    result.world.events = (result.world.events || []).map((e) => {
      const old = oldEvents[e.id];
      if (old && old.locked) return { ...e, ...old };
      return { ...e, locked: old?.locked || false };
    });
    // 伏笔
    const oldFore = Object.fromEntries((oldCard.foreshadowing || []).map((f) => [f.id, f]));
    result.foreshadowing = (newCard.foreshadowing || []).map((f) => {
      const old = oldFore[f.id];
      if (old && old.locked) return { ...f, ...old };
      return { ...f, locked: old?.locked || false };
    });
    return result;
  }

  /* ================= 故事记忆抽屉 ================= */
  function renderMemoryDrawer() {
    if (!state.story) return;
    const card = state.story.stateCard || Store.emptyStateCard();

    el.memCharacters.innerHTML = (card.characters || []).map((c) => `
      <div class="mem-item" data-char-id="${c.id}">
        <span class="mem-text"><b>${escapeHtml(c.name || '未命名')}</b> ${escapeHtml(c.role || '')}｜${escapeHtml(c.traits || '')}｜状态：${escapeHtml(c.status || '')}</span>
        <span class="lock-icon ${c.locked ? 'locked' : ''}" data-lock-char="${c.id}">${c.locked ? '🔒' : '🔓'}</span>
      </div>
    `).join('') || '<div class="mem-item"><span class="mem-text">暂无角色</span></div>';

    el.memWorld.innerHTML = `
      <div class="mem-item"><span class="mem-text">时间：${escapeHtml(card.world?.time || '—')}</span></div>
      <div class="mem-item"><span class="mem-text">地点：${escapeHtml(card.world?.place || '—')}</span></div>
      ${(card.world?.events || []).map((e) => `
        <div class="mem-item" data-event-id="${e.id}">
          <span class="mem-text">${escapeHtml(e.text || '')}</span>
          <span class="lock-icon ${e.locked ? 'locked' : ''}" data-lock-event="${e.id}">${e.locked ? '🔒' : '🔓'}</span>
        </div>
      `).join('')}
    `;

    el.memForeshadow.innerHTML = (card.foreshadowing || []).map((f) => `
      <div class="mem-item" data-fore-id="${f.id}">
        <span class="mem-text">${escapeHtml(f.text || '')} ${f.resolved ? '（已回收）' : ''}</span>
        <span class="lock-icon ${f.locked ? 'locked' : ''}" data-lock-fore="${f.id}">${f.locked ? '🔒' : '🔓'}</span>
      </div>
    `).join('') || '<div class="mem-item"><span class="mem-text">暂无伏笔</span></div>';

    el.memStyle.innerHTML = `<div class="mem-item"><span class="mem-text">${escapeHtml(card.styleNote || '—')}</span></div>`;

    // 绑定锁定
    el.memoryDrawer.querySelectorAll('[data-lock-char]').forEach((b) => {
      b.addEventListener('click', () => toggleLock('char', b.dataset.lockChar));
    });
    el.memoryDrawer.querySelectorAll('[data-lock-event]').forEach((b) => {
      b.addEventListener('click', () => toggleLock('event', b.dataset.lockEvent));
    });
    el.memoryDrawer.querySelectorAll('[data-lock-fore]').forEach((b) => {
      b.addEventListener('click', () => toggleLock('fore', b.dataset.lockFore));
    });
  }

  async function toggleLock(type, id) {
    const card = state.story.stateCard;
    if (type === 'char') {
      const c = card.characters.find((x) => x.id === id);
      if (c) c.locked = !c.locked;
    } else if (type === 'event') {
      const e = card.world.events.find((x) => x.id === id);
      if (e) e.locked = !e.locked;
    } else if (type === 'fore') {
      const f = card.foreshadowing.find((x) => x.id === id);
      if (f) f.locked = !f.locked;
    }
    await Store.saveStory(state.story);
    renderMemoryDrawer();
  }

  el.memoryOpenBtn.addEventListener('click', () => {
    el.memoryDrawer.classList.remove('hidden');
    renderMemoryDrawer();
  });
  el.memoryCloseBtn.addEventListener('click', () => el.memoryDrawer.classList.add('hidden'));

  /* ================= 意图输入 → 两段续写 ================= */
  let pendingIntent = '';

  el.intentSendBtn.addEventListener('click', () => {
    const intent = el.intentInput.value.trim();
    pendingIntent = intent;
    el.intentInput.value = '';
    startBranch(intent);
  });
  el.intentInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') el.intentSendBtn.click();
  });

  el.composerHints.querySelectorAll('.hint-chip').forEach((c) => {
    c.addEventListener('click', () => {
      if (c.classList.contains('skip')) {
        pendingIntent = '';
        startBranch('');
      } else {
        el.intentInput.value = c.textContent;
        el.intentInput.focus();
      }
    });
  });

  async function startBranch(intent) {
    if (state.generating) { toast('正在生成中…'); return; }
    if (!ensureKey()) return;
    if (!state.story) { toast('先创建一个故事'); return; }
    if (!state.currentParentId) {
      state.currentParentId = state.story.mainPathId;
    }
    state.generating = true;
    el.intentSendBtn.disabled = true;

    const wordCount = parseInt(el.wordCountInput.value) || 800;
    const single = el.singleBranchToggle.checked;

    try {
      // 1. 生成分化轴
      const axis = await generateAxis(intent, wordCount);
      state.pendingBranch = { axis, intent, wordCount, single };
      renderBranchArea(axis, single);

      // 2. 顺序生成
      const leftNode = await generateBranchNode(axis, axis.leftLabel, intent, wordCount, 'left');
      if (!single) {
        await generateBranchNode(axis, axis.rightLabel, intent, wordCount, 'right');
      }
    } catch (e) {
      toast(e.message || '续写失败');
    } finally {
      state.generating = false;
      el.intentSendBtn.disabled = false;
    }
  }

  async function generateAxis(intent, wordCount) {
    const path = getMainPath();
    const recent = path.slice(-3).map((n) => n.editedContent || n.content).join('\n\n');
    const sys = `你是故事续写的分叉设计师。根据当前故事状态和用户意图，设计这一次两条续写路线的差异。只输出 JSON：
{"axis":"分化类型，如：关系分化/信息分化/结构分化/情绪分化","leftLabel":"左路标签，4字以内","rightLabel":"右路标签，4字以内","reason":"一句话说明为什么这样分"}。`;
    const user = `当前故事记忆：${JSON.stringify(state.story.stateCard || {})}
最近正文：${recent}
用户意图：${intent || '（未指定，顺着写）'}`;
    return DS.chatJSON([
      { role: 'system', content: sys },
      { role: 'user', content: user },
    ], { temperature: 0.8 });
  }

  function renderBranchArea(axis, single) {
    el.branchArea.classList.remove('hidden');
    el.branchAxis.textContent = `分化轴：${axis.axis} · ${axis.reason || ''}`;
    const side = (label, key) => `
      <div class="branch-card ${single && key === 'right' ? 'hidden' : ''}" data-branch="${key}">
        <span class="branch-label">${escapeHtml(label)}</span>
        <div class="node-text skeleton">生成中…</div>
        <div class="branch-actions"></div>
      </div>
    `;
    el.branchCards.innerHTML = side(axis.leftLabel, 'left') + (single ? '' : side(axis.rightLabel, 'right'));
  }

  async function generateBranchNode(axis, label, intent, wordCount, side) {
    const path = getMainPath();
    const recent = path.slice(-3).map((n) => n.editedContent || n.content).join('\n\n');
    const sys = `你是一个小说家，续写故事。当前路线：${axis.axis}，本段走「${label}」方向。约 ${wordCount} 字，中文，第三人称，文风克制有质感，承接上文，不要总结，不要标题。只输出正文。`;
    const user = `故事记忆：${JSON.stringify(state.story.stateCard || {})}
最近正文：${recent}
用户意图：${intent || '（未指定，顺着写）'}
本段方向：${label}`;

    const card = document.querySelector(`[data-branch="${side}"]`);
    const textEl = card?.querySelector('.node-text');

    const node = {
      id: Store.uid('n'),
      storyId: state.story.id,
      parentId: state.currentParentId,
      content: '',
      editedContent: null,
      authorType: 'ai',
      choiceMeta: { axis: axis.axis, leftLabel: axis.leftLabel, rightLabel: axis.rightLabel, chosen: null, chosenLabel: label, intent, wordCount },
      versions: [],
      createdAt: Date.now(),
    };

    try {
      const full = await DS.chatStream(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        (_d, fullText) => { if (textEl) textEl.textContent = fullText; },
        { temperature: 0.9 }
      );
      node.content = full;
      if (textEl) textEl.classList.remove('skeleton');
      // 生成完毕，给卡片加选择按钮
      if (card) {
        const actions = card.querySelector('.branch-actions');
        actions.innerHTML = `<button class="btn-primary small" data-pick="${side}">选这条</button>`;
        actions.querySelector('[data-pick]').addEventListener('click', () => pickBranch(side, node));
      }
      // 暂存节点，等用户选择
      state.pendingBranch[side + 'Node'] = node;
      return node;
    } catch (e) {
      if (textEl) textEl.textContent = '生成失败：' + (e.message || '未知错误');
      throw e;
    }
  }

  async function pickBranch(side, node) {
    const other = side === 'left' ? state.pendingBranch.rightNode : state.pendingBranch.leftNode;
    // 选中的成为主路径
    node.choiceMeta.chosen = true;
    await Store.saveNode(node);
    state.nodes.push(node);
    state.story.mainPathId = node.id;
    state.currentParentId = node.id;

    // 未选中的也保存为旁支（标记 chosen=false）
    if (other && other.content) {
      other.choiceMeta.chosen = false;
      await Store.saveNode(other);
      state.nodes.push(other);
    }

    await Store.saveStory(state.story);
    el.branchArea.classList.add('hidden');
    state.pendingBranch = null;
    renderStoryStream();
    renderStoryTree();
    await updateStateCardAfterNode(state.story, node);
  }

  /* ================= 新故事 / 导入导出 ================= */
  el.newStoryBtn.addEventListener('click', () => {
    if (state.story && !confirm('新建故事会离开当前故事，确定？')) return;
    state.story = null;
    state.nodes = [];
    state.currentParentId = null;
    el.storyStream.classList.add('hidden');
    el.branchArea.classList.add('hidden');
    el.emptyState.classList.remove('hidden');
    el.keywordInput.value = '';
    renderStoryTree();
  });

  async function download(filename, content, type = 'text/plain') {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  el.exportMdBtn.addEventListener('click', async () => {
    if (!state.story) { toast('还没有故事'); return; }
    try {
      const md = await Store.exportMarkdown(state.story.id);
      await download(`${state.story.title || 'story'}.md`, md, 'text/markdown');
      toast('已导出 Markdown');
    } catch (e) { toast(e.message || '导出失败'); }
  });

  el.exportJsonBtn.addEventListener('click', async () => {
    if (!state.story) { toast('还没有故事'); return; }
    try {
      const data = await Store.exportJSON(state.story.id);
      await download(`${state.story.title || 'story'}.json`, JSON.stringify(data, null, 2), 'application/json');
      toast('已导出 JSON');
    } catch (e) { toast(e.message || '导出失败'); }
  });

  el.importFile.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const story = await Store.importFile(text, file.name);
      await loadStory(story.id);
      toast('导入成功');
    } catch (err) {
      toast('导入失败：' + (err.message || '格式不支持'));
    } finally {
      e.target.value = '';
    }
  });

  /* ================= 加载已有故事 ================= */
  async function loadStory(storyId) {
    const story = await Store.getStory(storyId);
    if (!story) return;
    const nodes = await Store.getNodesByStory(storyId);
    state.story = story;
    state.nodes = nodes;
    state.currentParentId = story.mainPathId;
    el.emptyState.classList.add('hidden');
    el.storyStream.classList.remove('hidden');
    el.branchArea.classList.add('hidden');
    renderStoryStream();
    renderStoryTree();
    renderMemoryDrawer();
  }

  /* ================= 启动 ================= */
  async function init() {
    await Store.openDB();
    renderSamples();
    loadPrefsToUI();
    if (!DS.hasKey()) {
      el.keyModal.classList.remove('hidden');
    }
    // 加载最近的故事
    const stories = await Store.listStories();
    if (stories.length) {
      await loadStory(stories[0].id);
    }
  }

  init();
})();