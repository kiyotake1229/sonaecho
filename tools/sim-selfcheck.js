/* そなえ帳: iOS シミュレータでの自己診断と撮影の段取り（GitHub Actions 専用）
   .github/workflows/ios-sim-check.yml が www/index.html の </body> の前に入れる。リポジトリの index.html には入らない。
   結果は1行ずつ「SC|種類|内容」で console とアプリのキャッシュ（Library/Caches/selfcheck.log）に書く。tools/sim-run.sh が読む。
     SC|INFO|…  情報   SC|OK|…  確認できた   SC|ERR|…  失敗   SC|SHOT|名前  この画面を撮ってよい   SC|DONE  終わり
   撮影は「合図 → 撮り終えた返事を待つ → 次の画面」の順。sim-run.sh が撮り終えると Library/Caches/ack-名前 を置く。
   （CI の Mac は遅く、合図を拾うのが数十秒遅れることがあるため。返事を待たないと、後の画面をまとめて撮ってしまう） */
(function(){
  const lines=[];
  const P=()=>(window.Capacitor&&window.Capacitor.Plugins)||{};
  let busy=false,again=false;
  async function flush(){if(busy){again=true;return;}busy=true;try{await P().Filesystem.writeFile({path:"selfcheck.log",directory:"CACHE",data:lines.join("\n")+"\n",encoding:"utf8"});}catch(e){}busy=false;if(again){again=false;flush();}}
  function log(kind,msg){const l="SC|"+kind+(msg!==undefined?"|"+msg:"");lines.push(l);try{console.log(l);}catch(e){}flush();}
  window.addEventListener("error",e=>log("ERR","js "+(e.message||e)));
  window.addEventListener("unhandledrejection",e=>log("ERR","promise "+((e.reason&&e.reason.message)||e.reason)));
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  /* 撮影の合図を出し、撮り終えた返事（ack-名前 のファイル）が来るまで待つ。2分来なければ記録だけして進む */
  async function shot(name){log("SHOT",name);const t0=Date.now();while(Date.now()-t0<120000){try{await P().Filesystem.readFile({path:"ack-"+name,directory:"CACHE",encoding:"utf8"});return;}catch(e){}await wait(400);}log("INFO","shot-timeout "+name);}
  async function check(name,fn){try{const v=await fn();log("OK",name+(v!==undefined?" "+v:""));}catch(e){log("ERR",name+" "+((e&&e.message)||e));}}
  window.addEventListener("load",async()=>{
    await wait(2500);
    const C=window.Capacitor||{};
    log("INFO","native="+!!(C.isNativePlatform&&C.isNativePlatform())+" platform="+(C.getPlatform?C.getPlatform():"?")+" ver="+(typeof APP_VER!=="undefined"?APP_VER:"?")+" size="+innerWidth+"x"+innerHeight);
    const names=["App","Filesystem","Haptics","LocalNotifications","Preferences","Share","StatusBar"];
    log("INFO","plugins="+names.map(n=>n+":"+(P()[n]?"yes":"no")).join(","));
    names.forEach(n=>{if(!P()[n])log("ERR","plugin missing "+n);});
    await check("preferences",async()=>{await P().Preferences.set({key:"sc",value:"ok"});const r=await P().Preferences.get({key:"sc"});if(r.value!=="ok")throw new Error("value "+r.value);return r.value;});
    await check("filesystem",async()=>{const w=await P().Filesystem.writeFile({path:"sc.txt",directory:"CACHE",data:"ok",encoding:"utf8"});const r=await P().Filesystem.readFile({path:"sc.txt",directory:"CACHE",encoding:"utf8"});if(r.data!=="ok")throw new Error("read "+r.data);return w.uri;});
    await check("notifications-permission",async()=>{const p=await P().LocalNotifications.checkPermissions();return p.display;});
    await check("haptics",async()=>{await P().Haptics.impact({style:"LIGHT"});});
    await check("statusbar",async()=>{const i=await P().StatusBar.getInfo();return i.style;});
    /* サンプルデータで画面を順に出して撮る（トースト・アニメーション・サンプル表示の帯は出さない） */
    try{toast=function(){};}catch(e){}
    const st=document.createElement("style");st.textContent="*{animation:none!important;transition:none!important}";document.head.appendChild(st);
    document.getElementById("ob").classList.remove("show");
    loadDemo();S.demo=false;save();
    await wait(1000);
    await check("save-to-preferences",async()=>{const r=await P().Preferences.get({key:STORE_KEY});const j=JSON.parse(r.value||"{}");if(!(j.items&&j.items.length>=20))throw new Error("items "+(j.items&&j.items.length));return j.items.length+" items";});
    const has=f=>typeof window[f]==="function";
    const steps=[
      ["home",()=>{closeSheet();showTab("home");}],
      ["score",()=>sheetScore()],
      ["stock",()=>{closeSheet();stockSeg="exp";showTab("stock");}],
      ["sos",()=>{closeSheet();showTab("sos");}],
      ["ration",()=>sheetRation()],
      ["paper",()=>sheetPaper()],
    ];
    /* v1.2: 点検（2か所目まで進める）・家族の安否（3人分を記録）・まとめて追加（3品を選んだ状態） */
    if(has("startInspect"))steps.push(["inspect",()=>{closeSheet();showTab("home");startInspect();if(insp){insp.step=Math.min(2,insp.places.length);sheetInspect();}}]);
    if(has("sheetSafety"))steps.push(["safety",()=>{closeSheet();showTab("sos");const f=S.family;["ok","ok","","hurt"].forEach((st,i)=>{if(st&&f[i])setSafety(f[i].id,st);});sheetSafety();}]);
    if(has("setAddMode"))steps.push(["addmulti",()=>{closeSheet();stockSeg="list";showTab("stock");sheetAdd();setAddMode(true);[0,0,8,8,8,31].forEach(i=>pickPreset(i));}]);
    steps.push(["dark",()=>{closeSheet();S.settings.theme="dark";applyTheme();showTab("home");}]);
    for(const [name,fn] of steps){try{fn();window.scrollTo(0,0);}catch(e){log("ERR","step "+name+" "+e.message);}await wait(1500);await shot(name);}
    /* 大きい画面（iPad）では2列、iPhone では1列になっているか */
    await check("layout",async()=>{closeSheet();showTab("home");const d=getComputedStyle(document.querySelector(".screen.active")).display,w=innerWidth;if((w>=760)!==(d==="grid"))throw new Error("width "+w+" display "+d);return w+"px "+d;});
    if(has("safetyText"))await check("safety-text",async()=>{const t=safetyText();if(!/無事/.test(t))throw new Error(t);return t.split("\n").length+" lines";});
    await check("statusbar-dark",async()=>{const i=await P().StatusBar.getInfo();if(i.style!=="DARK")throw new Error("style "+i.style);return i.style;});
    /* 最後に、防災カードの画像を共有シートで開いて撮る（Filesystem に書き出し → Share） */
    S.settings.theme="auto";applyTheme();closeSheet();showTab("sos");
    /* sharePaper は共有シートが閉じるまで戻らないので待たない */
    try{sheetPaper();sharePaper().then(()=>log("INFO","share-sheet-closed")).catch(e=>log("ERR","share "+((e&&e.message)||e)));}catch(e){log("ERR","share "+e.message);}
    await wait(3500);await shot("share");
    log("DONE");
  });
})();
