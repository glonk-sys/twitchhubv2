// ---- Settings (localStorage + BroadcastChannel)
(function(){
  const KEY = "twitch_hub_settings_v1";
  const DEFAULTS = {
    chatbox:{ channel:"", max:12, fontSize:18, fade:0.8, life:25, theme:"dark", hideBadges:false },
    alerts:{ durationMs:4500 }
  };
  function deepMerge(base, extra){
    const out = { ...base };
    for(const k in extra){
      if(extra[k] && typeof extra[k]==="object" && !Array.isArray(extra[k])){
        out[k] = deepMerge(out[k]||{}, extra[k]);
      } else out[k] = extra[k];
    }
    return out;
  }
  function load(){
    try{
      const raw = localStorage.getItem(KEY);
      if(!raw) return structuredClone(DEFAULTS);
      return deepMerge(structuredClone(DEFAULTS), JSON.parse(raw));
    }catch{ return structuredClone(DEFAULTS); }
  }
  function save(next){
    const merged = deepMerge(load(), next || {});
    localStorage.setItem(KEY, JSON.stringify(merged));
    return merged;
  }
  function broadcast(current){
    const bc = new BroadcastChannel("twitch_hub_settings");
    bc.postMessage(current || load());
  }
  function onBroadcast(cb){
    const bc = new BroadcastChannel("twitch_hub_settings");
    bc.onmessage = (e)=> cb && cb(e.data);
    return bc;
  }
  window.TWHSettings = { load, save, broadcast, onBroadcast, defaults: structuredClone(DEFAULTS) };
})();

// ---- Twitch OAuth (Implicit Grant) + auto-apply channel
(function(){
  const config = {
    client_id: "s8jstf4kvbh3t8tw4ws6dv9rhhmjhx", // <-- set this for GitHub Pages!
    // If deploying at https://<user>.github.io/<repo>/
    redirect_uri: "https://glonk-sys.github.io/twitchhub/admin.html",
    // If deploying at https://<user>.github.io/ (user site), use "/admin.html" without repo segment:
    // redirect_uri: "https://<YOUR_USER>.github.io/admin.html",
    scopes: ["chat:read"],
  };
  const STORE_KEY = "twitch_auth_v1";

  function saveAuth(a){ localStorage.setItem(STORE_KEY, JSON.stringify(a)); return a; }
  function getAuth(){ try{ return JSON.parse(localStorage.getItem(STORE_KEY)||"{}"); }catch{ return {}; } }
  function clearAuth(){ localStorage.removeItem(STORE_KEY); }

  function buildAuthUrl(){
    const state = Math.random().toString(36).slice(2);
    const params = new URLSearchParams({
      client_id: config.client_id,
      redirect_uri: config.redirect_uri,
      response_type: "token",
      scope: config.scopes.join(" "),
      force_verify: "true",
      state
    });
    return `https://id.twitch.tv/oauth2/authorize?${params.toString()}`;
  }
  function handleRedirectHash(){
    if(!location.hash.includes("access_token=")) return null;
    const p = new URLSearchParams(location.hash.slice(1));
    const access_token = p.get("access_token");
    const expires_in = Number(p.get("expires_in")||"0");
    const token_type = p.get("token_type")||"bearer";
    history.replaceState({}, document.title, location.pathname + location.search);
    if(!access_token) return null;
    return saveAuth({ access_token, token_type, expires_at: Date.now() + expires_in*1000 });
  }
  async function fetchUser(auth){
    const r = await fetch("https://api.twitch.tv/helix/users", {
      headers: { "Authorization": `Bearer ${auth.access_token}`, "Client-Id": config.client_id }
    });
    if(!r.ok) throw new Error("Twitch user fetch failed");
    const data = await r.json();
    const me = data.data?.[0];
    if(!me) throw new Error("No user");
    return saveAuth({ ...auth, user: me, login: me.login, user_id: me.id, display_name: me.display_name });
  }
  function isExpired(auth){ return !(auth?.access_token && auth?.expires_at) || Date.now() > auth.expires_at - 60*1000; }

  async function ensureLogin(){
    let auth = handleRedirectHash() || getAuth();
    if(!auth?.access_token || isExpired(auth)){ location.href = buildAuthUrl(); return new Promise(()=>{}); }
    if(!auth.user){ auth = await fetchUser(auth); }
    // auto-apply channel
    const s = TWHSettings.load();
    if(s.chatbox.channel !== auth.login){
      TWHSettings.save({ chatbox: { channel: auth.login } });
      TWHSettings.broadcast();
    }
    return auth;
  }
  function logout(){ clearAuth(); location.reload(); }

  window.TwitchAuth = { ensureLogin, logout, getAuth, config };
})();
