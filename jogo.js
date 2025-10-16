/* jogo.js - versão corrigida e mais robusta
   - Gerencia perfil, coins, loja, ranking, gameplay (multiplos fantasmas, zig-zag, shooting)
   - Salva dados em localStorage
*/

// ----- CONFIG -----
const STORAGE_KEYS = {
    PROFILE: 'mf_profile',
    COINS: 'mf_coins',
    ITEMS: 'mf_items',
    RANKING: 'mf_ranking'
  };
  
  let altura = 0, largura = 0;
  let vidas = 3;
  let tempo = 30; // tempo padrão (s)
  let spawnInterval = 1500; // intervalo entre spawns (ms)
  let spawnTimer = null;
  let gameTimer = null;
  let ghostIdCounter = 0;
  let activeGhosts = {};
  let coinsThisRun = 0;
  let player = null;
  
  // Loja default
  const SHOP = [
    {id: 'life1', name: 'Vida +1', price: 50, type: 'consumable', effect: (g)=>{ g.addLife(1); }},
    {id: 'cursor1', name: 'Cursor Neon', price: 30, type: 'item', effect: (g)=>{ setCursor('mouse-neon.png'); }},
    {id: 'power_speed', name: 'Velocidade - fantasmas lentos (10s)', price: 60, type: 'consumable', effect: (g)=>{ g.applySlow(10000); }},
    {id: 'theme_dark', name: 'Tema Escuro (permanente)', price: 80, type: 'item', effect: (g)=>{ document.body.classList.add('theme-dark'); }},
    {id: 'multi_shot', name: 'Tiro Triplo (permanente)', price: 100, type: 'item', effect: (g)=>{ g.equip('multi_shot'); }}
  ];
  
  // ----- STORAGE / PROFILE / RANKING -----
  function initStorage(){
    if(!localStorage.getItem(STORAGE_KEYS.COINS)) localStorage.setItem(STORAGE_KEYS.COINS, '0');
    if(!localStorage.getItem(STORAGE_KEYS.ITEMS)) localStorage.setItem(STORAGE_KEYS.ITEMS, JSON.stringify([]));
    if(!localStorage.getItem(STORAGE_KEYS.RANKING)) localStorage.setItem(STORAGE_KEYS.RANKING, JSON.stringify([]));
    if(!localStorage.getItem(STORAGE_KEYS.PROFILE)) localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify({name:'Anon'}));
  }
  
  function saveProfile(data){ localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(data)); player = loadProfile(); }
  function loadProfile(){ try{ return JSON.parse(localStorage.getItem(STORAGE_KEYS.PROFILE) || '{}'); }catch(e){ return {name:'Anon'}; } }
  function getCoins(){ return Number(localStorage.getItem(STORAGE_KEYS.COINS) || 0); }
  function setCoins(v){ localStorage.setItem(STORAGE_KEYS.COINS, String(v)); renderCoins(); }
  function addCoins(n){ setCoins(getCoins()+n); }
  function getItems(){ try{ return JSON.parse(localStorage.getItem(STORAGE_KEYS.ITEMS)||'[]'); }catch(e){ return []; } }
  function saveItems(a){ localStorage.setItem(STORAGE_KEYS.ITEMS, JSON.stringify(a)); }
  function addItem(id){ const items = getItems(); if(!items.includes(id)){ items.push(id); saveItems(items); } }
  
  function pushRanking(entry){ const r = JSON.parse(localStorage.getItem(STORAGE_KEYS.RANKING)||'[]'); r.push(entry); r.sort((a,b)=>b.score-a.score); localStorage.setItem(STORAGE_KEYS.RANKING, JSON.stringify(r.slice(0,50))); }
  function readRanking(){ try{ return JSON.parse(localStorage.getItem(STORAGE_KEYS.RANKING)||'[]'); }catch(e){ return []; } }
  
  // ----- UI helpers (menu/shop/ranking) -----
  function renderProfileInMenu(){
    const p = loadProfile();
    const pi = document.getElementById('profileInfo');
    if(pi) pi.innerText = `Olá, ${p.name || 'Anon'}`;
    const hudp = document.getElementById('hudPlayer');
    if(hudp) hudp.innerText = p.name || 'Anon';
    player = p;
  }
  
  function renderCoins(){
    const c1 = document.getElementById('coinsCount');
    if(c1) c1.innerText = getCoins();
    const c2 = document.getElementById('hudCoins');
    if(c2) c2.innerText = getCoins();
  }
  
  function renderRanking(){
    const list = readRanking();
    const el = document.getElementById('rankingList');
    if(!el) return;
    el.innerHTML = list.map(l=>`<li>${escapeHtml(l.name)} — ${l.score} pts (${new Date(l.when).toLocaleString()})</li>`).join('');
  }
  
  function renderShop(){
    const el = document.getElementById('shopItems');
    if(!el) return;
    el.innerHTML = SHOP.map(s=>{
      const owned = getItems().includes(s.id);
      return `<div class='shop-item'><b>${s.name}</b> — ${s.price} coins ${owned?'<em>(comprado)</em>':''} <button onclick="buyItem('${s.id}')">Comprar</button></div>`;
    }).join('');
  }
  
  function renderShopInGame(){
    const el = document.getElementById('shopItemsGame');
    if(!el) return;
    el.innerHTML = SHOP.map(s=>{
      const owned = getItems().includes(s.id);
      return `<div class='shop-item'><b>${s.name}</b> — ${s.price} coins ${owned?'<em>(comprado)</em>':''} <button onclick="buyItem('${s.id}')">Comprar</button></div>`;
    }).join('');
  }
  
  function buyItem(id){
    const item = SHOP.find(x=>x.id===id);
    if(!item) return alert('Item não encontrado');
    const coins = getCoins();
    if(coins < item.price) return alert('Moedas insuficientes');
    setCoins(coins - item.price);
    if(item.type === 'item') addItem(item.id);
    // aplicar efeito (se jogo estiver rodando, passa controller, senão dummy)
    try{ item.effect(gameController || dummyGameController); }catch(e){ console.error('Erro ao aplicar efeito:', e); }
    renderShop();
    renderShopInGame();
    alert('Compra concluída!');
  }
  
  function openModal(id){ const el = document.getElementById(id); if(el) el.classList.remove('hidden'); }
  function closeModal(id){ const el = document.getElementById(id); if(el) el.classList.add('hidden'); }
  
  // ----- GAME CONTROLLER -----
  class GameController{
    constructor(){
      this.lives = 3;
      this.coins = 0;
      this.equipped = {};
      this.slowActive = false;
      this.slowTimeout = null;
    }
    start(){
      vidas = this.lives;
      coinsThisRun = 0;
      player = loadProfile();
      renderProfileInMenu(); renderCoins();
      ajustaTamanhoPalcoJogo();
      const cron = document.getElementById('cronometro');
      if(cron) cron.innerText = tempo;
      this.spawnRate = spawnInterval;
      // spawn loop
      spawnTimer = setInterval(()=>this.spawnGhost(), this.spawnRate);
      gameTimer = setInterval(()=>this.tick(), 1000);
    }
    end(won=false){
      clearInterval(spawnTimer); clearInterval(gameTimer);
      spawnTimer = null; gameTimer = null;
      if(won){
        const entry = {name: player.name||'Anon', score: coinsThisRun, when: Date.now()};
        pushRanking(entry);
        addCoins(coinsThisRun);
        alert(`Você venceu! Coins ganhos: ${coinsThisRun}`);
        window.location.href='vitoria.html';
      } else {
        pushRanking({name: player.name||'Anon', score: coinsThisRun, when: Date.now()});
        addCoins(Math.floor(coinsThisRun/2));
        window.location.href='gameover.html';
      }
    }
    addLife(n){ this.lives = Math.min(5, this.lives + n); vidas = this.lives; updateLivesUI(); }
    equip(id){ this.equipped[id] = true; updateLivesUI(); }
    applySlow(ms){ this.slowActive = true; if(this.slowTimeout) clearTimeout(this.slowTimeout); this.slowTimeout = setTimeout(()=>{ this.slowActive=false; }, ms); }
    spawnGhost(){
      const n = Math.random() < 0.2 ? 3 : (Math.random() < 0.5 ? 2 : 1);
      for(let i=0;i<n;i++) this._spawnOne();
    }
    _spawnOne(){
      ghostIdCounter++;
      const id = 'g'+ghostIdCounter;
      const el = document.createElement('img');
      el.src='fantasma.png';
      el.className = `mosquito${Math.floor(Math.random()*3)+1} ` + (Math.random()<0.5?'ladoA':'ladoB');
      el.style.position='absolute';
      el.id = id;
      const gameArea = document.getElementById('gameArea') || document.body;
      // starting pos
      const maxW = Math.max(100, largura-100);
      const maxH = Math.max(100, altura-200);
      const x = Math.floor(Math.random() * maxW);
      const y = Math.floor(Math.random() * maxH);
      el.style.left = x + 'px'; el.style.top = y + 'px';
      gameArea.appendChild(el);
  
      const speed = (this.slowActive?0.5:1) * (0.5 + Math.random()*1.2);
      const amplitude = 20 + Math.random()*80; // zig-zag amplitude
      const freq = 0.02 + Math.random()*0.06; // frequency
      const directionX = Math.random()<0.5 ? -1:1;
      const born = Date.now();
  
      activeGhosts[id] = {el, x, y, speed, amplitude, freq, directionX, born};
  
      el.onclick = (ev)=>{
        ev.stopPropagation();
        this.shoot(id);
      };
  
      setTimeout(()=>{
        if(activeGhosts[id]) this.removeGhost(id, false);
      }, 6000 + Math.random()*4000);
    }
    shoot(id){
      const data = activeGhosts[id];
      if(!data) return;
      const gained = 10 + Math.floor(Math.random()*10);
      coinsThisRun += gained;
      // atualiza UI de coins sem mexer no armazenamento do jogador ainda
      renderCoins();
      showHUDFeedback(`+${gained} coins`);
  
      if(this.equipped['multi_shot']){
        const keys = Object.keys(activeGhosts).filter(k=>k!==id);
        if(keys.length>0){ const other = keys[Math.floor(Math.random()*keys.length)]; this._killGhost(other); }
      }
      this._killGhost(id);
    }
    _killGhost(id){
      const g = activeGhosts[id]; if(!g) return;
      try{ g.el.classList.add('dead'); }catch(e){}
      try{ g.el.remove(); }catch(e){}
      delete activeGhosts[id];
    }
    removeGhost(id, clicked){
      if(activeGhosts[id]){
        try{ activeGhosts[id].el.remove(); }catch(e){}
        delete activeGhosts[id];
        if(!clicked){
          this.lives--;
          updateLivesUI();
          showHUDFeedback('Você foi atingido!');
          if(this.lives<=0) this.end(false);
        }
      }
    }
    tick(){
      // update clock
      tempo -= 1;
      if(tempo < 0){ this.end(true); return; }
      const cron = document.getElementById('cronometro');
      if(cron) cron.innerText = tempo;
      const now = Date.now();
      for(const id in activeGhosts){
        const g = activeGhosts[id];
        g.x += g.directionX * g.speed * 3;
        g.y += Math.sin((now - g.born) * g.freq) * (g.amplitude * 0.02);
        if(g.x < 0) g.x = 0; if(g.x > largura-80) g.x = largura-80;
        if(g.y < 0) g.y = 0; if(g.y > altura-120) g.y = altura-120;
        try{
          g.el.style.left = Math.round(g.x) + 'px';
          g.el.style.top = Math.round(g.y) + 'px';
        }catch(e){}
      }
    }
  }
  
  // dummy controller used by shop effects when game not running
  const dummyGameController = {
    addLife: ()=>{ alert('Compreu vida: só funciona em jogo'); },
    applySlow: ()=>{ alert('Compreu slow: só funciona em jogo'); },
    equip: ()=>{}
  };
  
  let gameController = null;
  
  function startGame(){
    tempo = 30;
    // limpar possíveis fantasmas antigos
    Object.keys(activeGhosts).forEach(k=>{
      try{ activeGhosts[k].el.remove(); }catch(e){}; delete activeGhosts[k];
    });
    gameController = new GameController();
    gameController.start();
    renderProfileInMenu(); renderCoins(); renderShopInGame(); updateLivesUI();
  }
  
  function endEarly(){ if(confirm('Sair do jogo?')){ gameController && gameController.end(false); } }
  
  function updateLivesUI(){
    for(let i=1;i<=5;i++){
      const img = document.getElementById('v'+i);
      if(!img) continue;
      img.src = (i<=vidas)?'coracao_cheio.png':'coracao_vazio.png';
    }
    const hudPower = document.getElementById('hudPower');
    if(hudPower) hudPower.innerText = Object.keys(gameController?gameController.equipped:{}).join(',')||'Nenhum';
  }
  
  // cursor changer
  function setCursor(file){ try{ document.documentElement.style.cursor = `url(${file}) 30 30, auto`; }catch(e){} }
  
  // HUD feedback
  function showHUDFeedback(text){
    const el = document.getElementById('hudFeedback');
    if(!el) return;
    el.innerText = text;
    el.classList.add('visible');
    setTimeout(()=>{ el.classList.remove('visible'); }, 1200);
  }
  
  // Utilities
  function escapeHtml(s){ return String(s).replace(/[&<>\"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }
  
  // ----- basic page/game helpers -----
  function ajustaTamanhoPalcoJogo(){ altura = window.innerHeight; largura = window.innerWidth; const ga = document.getElementById('gameArea'); if(ga){ ga.style.width = largura+'px'; ga.style.height = altura+'px'; } }
  ajustaTamanhoPalcoJogo();
  
  // expose small functions to window for HTML
  window.initStorage = initStorage;
  window.renderShop = renderShop;
  window.renderRanking = renderRanking;
  window.buyItem = buyItem;
  window.openModal = openModal;
  window.closeModal = closeModal;
  window.renderShopInGame = renderShopInGame;
  window.renderProfileInMenu = renderProfileInMenu;
  window.startGame = startGame;
  window.endEarly = endEarly;
  
  // inicialização segura ao carregar a página
  document.addEventListener('DOMContentLoaded', ()=>{
    initStorage();
    renderProfileInMenu();
    renderCoins();
    renderShop();
    // se existir modal de loja em jogo, preenche também
    renderShopInGame();
  });
  