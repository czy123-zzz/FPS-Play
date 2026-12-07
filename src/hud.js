/**
 * HUD 控制：只负责把游戏状态写到 DOM，不包含游戏逻辑。
 */
export class HUD {
  constructor() {
    this.root = document.getElementById('hud');

    this.el = {
      score: document.getElementById('hud-score'),
      wave: document.getElementById('hud-wave'),
      kills: document.getElementById('hud-kills'),
      combo: document.getElementById('hud-combo'),
      hpBar: document.getElementById('hp-bar'),
      hpText: document.getElementById('hp-text'),
      ammoCurrent: document.getElementById('ammo-current'),
      ammoMax: document.getElementById('ammo-max'),
      reloadHint: document.getElementById('reload-hint'),
      hitmarker: document.getElementById('hitmarker'),
      waveBanner: document.getElementById('wave-banner'),
      killFeed: document.getElementById('kill-feed'),
      vignette: document.getElementById('damage-vignette'),
      crosshair: document.getElementById('crosshair'),
      chT: document.querySelector('.ch-t'),
      chB: document.querySelector('.ch-b'),
      chL: document.querySelector('.ch-l'),
      chR: document.querySelector('.ch-r'),
    };

    this._hitTimer = 0;
    this._vignette = 0;
    this._lastScore = 0;
  }

  show() { this.root.classList.remove('hidden'); }
  hide() { this.root.classList.add('hidden'); }

  setScore(v) {
    if (v === this._lastScore) return;
    this._lastScore = v;
    this.el.score.textContent = v;
  }
  setWave(v) { this.el.wave.textContent = v; }
  setKills(v) { this.el.kills.textContent = v; }

  setCombo(v) {
    this.el.combo.textContent = '×' + v;
    this.el.combo.classList.remove('pop');
    // 强制重排触发动画
    void this.el.combo.offsetWidth;
    this.el.combo.classList.add('pop');
    setTimeout(() => this.el.combo.classList.remove('pop'), 130);
  }

  setHp(hp, max) {
    const ratio = Math.max(0, Math.min(1, hp / max));
    this.el.hpBar.style.width = (ratio * 100).toFixed(1) + '%';
    this.el.hpText.textContent = Math.ceil(hp);
    this.el.hpBar.className = 'hp-bar' + (ratio < 0.3 ? ' low' : ratio < 0.6 ? ' mid' : '');
  }

  setAmmo(cur, max) {
    this.el.ammoCurrent.textContent = cur;
    this.el.ammoMax.textContent = max;
    this.el.ammoCurrent.classList.toggle('empty', cur === 0);
  }

  setReloadHint(show, reloading = false) {
    this.el.reloadHint.classList.toggle('show', show || reloading);
    this.el.reloadHint.classList.toggle('reloading', reloading);
    this.el.reloadHint.textContent = reloading ? '换弹中…' : '按 R 换弹';
  }

  showHitmarker(isKill = false) {
    const h = this.el.hitmarker;
    h.classList.add('show');
    h.classList.toggle('kill', isKill);
    clearTimeout(this._hitTimer);
    this._hitTimer = setTimeout(() => h.classList.remove('show'), 110);
  }

  /** 准星随移动 / 射击扩散 */
  setCrosshairSpread(px) {
    const v = Math.max(0, Math.min(18, px));
    this.el.chT.style.transform = `translateY(${-v}px)`;
    this.el.chB.style.transform = `translateY(${v}px)`;
    this.el.chL.style.transform = `translateX(${-v}px)`;
    this.el.chR.style.transform = `translateX(${v}px)`;
  }

  flashDamage(intensity = 0.7) {
    this._vignette = Math.min(1, this._vignette + intensity);
  }

  lowHpWarning(active) {
    if (active && this._vignette < 0.12) this._vignette = 0.12;
  }

  addKillFeed(text) {
    const div = document.createElement('div');
    div.className = 'feed-item';
    div.textContent = text;
    this.el.killFeed.appendChild(div);
    setTimeout(() => { div.style.opacity = '0'; }, 2200);
    setTimeout(() => { div.remove(); }, 2700);
    // 最多保留 5 条
    while (this.el.killFeed.children.length > 5) {
      this.el.killFeed.firstChild.remove();
    }
  }

  showWaveBanner(text, duration = 1800) {
    const b = this.el.waveBanner;
    b.textContent = text;
    b.classList.add('show');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => b.classList.remove('show'), duration);
  }

  update(dt) {
    // 红屏衰减
    if (this._vignette > 0.001) {
      this._vignette = Math.max(0, this._vignette - dt * 1.6);
      this.el.vignette.style.opacity = this._vignette.toFixed(3);
    } else if (this.el.vignette.style.opacity !== '0') {
      this.el.vignette.style.opacity = '0';
    }
  }
}