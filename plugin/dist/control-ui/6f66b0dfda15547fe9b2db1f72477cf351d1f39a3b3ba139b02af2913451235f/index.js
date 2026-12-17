var U="FIXTURE DATA \u2014 simulated board, no hardware connected",O=Object.freeze([Object.freeze({id:"fresh-hover",label:"Fresh fixture \u2014 simulated hover",ageMs:400,link:"connected",uptimeMs:184e3,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Synthetic hover sample, less than one second old."}),Object.freeze({id:"stale-hover",label:"Stale fixture \u2014 link still reported, sample aged out",ageMs:7e3,link:"connected",uptimeMs:190600,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Same synthetic hover, frozen behind a stale sample age."}),Object.freeze({id:"offline-disconnected",label:"Offline fixture \u2014 board link reported down",ageMs:22e3,link:"offline",uptimeMs:205600,rssiDbm:-73,freeHeapBytes:149504,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last known telemetry after the link went down."}),Object.freeze({id:"offline-lost",label:"Offline fixture \u2014 no sample received",ageMs:16e3,link:"connected",uptimeMs:199600,rssiDbm:-61,freeHeapBytes:150528,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last sample, old enough to count as offline."}),Object.freeze({id:"recovered-hover",label:"Fresh fixture \u2014 reconnected, uptime continued",ageMs:300,link:"connected",uptimeMs:362e3,rssiDbm:-55,freeHeapBytes:152576,altitudeM:1.24,rollDeg:-1.1,pitchDeg:.7,yawDeg:42,batteryPct:84,note:"Synthetic reconnect; uptime continues, so the fixture shows no reboot."})]);function R(e){return O.find(t=>t.id===e)}function X(){return O[0].id}function Q(e,t){let r=R(e);if(!r)throw new Error(`Unknown ClawCopter fixture scenario: ${String(e)}`);if(!Number.isFinite(t))throw new Error("Fixture clock must be a finite timestamp");return Object.freeze({source:"fixture",scenarioId:r.id,scenarioLabel:r.label,note:r.note,link:r.link,fixtureLabel:U,sample:Object.freeze({sampledAt:t-r.ageMs,uptimeMs:r.uptimeMs,rssiDbm:r.rssiDbm,freeHeapBytes:r.freeHeapBytes,altitudeM:r.altitudeM,rollDeg:r.rollDeg,pitchDeg:r.pitchDeg,yawDeg:r.yawDeg,batteryPct:r.batteryPct})})}function ue(e){if(!Number.isFinite(e))return"unknown age";if(e<1e3)return`${(e/1e3).toFixed(1)} s`;if(e<6e4)return`${Math.round(e/1e3)} s`;let t=Math.floor(e/6e4),r=Math.round(e%6e4/1e3);return`${t} min ${r} s`}function Y(e){if(!Number.isFinite(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),a=Math.floor(t%3600/60),n=t%60;return r>0?`${r} h ${String(a).padStart(2,"0")} min ${String(n).padStart(2,"0")} s`:`${a} min ${String(n).padStart(2,"0")} s`}function V(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function fe(e){return e?[`roll ${V(e.rollDeg)}`,`pitch ${V(e.pitchDeg)}`,`yaw ${V(e.yawDeg)}`].join(" \xB7 "):"Unavailable"}function pe({link:e,sampledAt:t,now:r,staleAfterMs:a=5e3,offlineAfterMs:n=15e3}){if(!Number.isFinite(t)||!Number.isFinite(r))return{state:"offline",ageMs:null,ageLabel:"unknown age",reason:"No usable telemetry sample; showing no readings."};let i=Math.max(0,r-t),s=ue(i);return e!=="connected"?{state:"offline",ageMs:i,ageLabel:s,reason:"Link reports offline; readings below are last known, not current."}:i>=n?{state:"offline",ageMs:i,ageLabel:s,reason:`No telemetry for ${s}; readings below are last known, not current.`}:i>=a?{state:"stale",ageMs:i,ageLabel:s,reason:`Last sample is ${s} old; readings are frozen and not current.`}:{state:"fresh",ageMs:i,ageLabel:s,reason:`Fixture sample received ${s} ago.`}}function me(e){return e==="fresh"?"Current fixture reading":e==="stale"?"Frozen last reading \u2014 not current":"Last known reading \u2014 not current"}function Z(e,t,{staleAfterMs:r=5e3,offlineAfterMs:a=15e3}={}){let n=e?.source==="fixture"?"fixture":"unknown",i=e?.sample??null,s=pe({link:e?.link,sampledAt:i?.sampledAt,now:t,staleAfterMs:r,offlineAfterMs:a}),u=n==="fixture",p=s.state,m={fresh:"FRESH FIXTURE",stale:"STALE FIXTURE \u2014 FROZEN",offline:"OFFLINE \u2014 LAST KNOWN"},d=u?i:null,A=u?e.fixtureLabel??U:"NO FIXTURE DATA \u2014 live telemetry is not implemented in this widget build",f=u?p:"offline",h=u?s:{...s,state:"offline",reason:"No fixture payload was provided; live telemetry is out of scope."},g=d?[{label:"Uptime",value:Y(d.uptimeMs)},{label:"Wi-Fi RSSI",value:Number.isFinite(d.rssiDbm)?`${Math.round(d.rssiDbm)} dBm`:"Unavailable"},{label:"Free heap",value:Number.isFinite(d.freeHeapBytes)?`${Math.round(d.freeHeapBytes/1024)} KiB`:"Unavailable"}]:[{label:"Uptime",value:"Unavailable"},{label:"Wi-Fi RSSI",value:"Unavailable"},{label:"Free heap",value:"Unavailable"}],x=d?[{label:"Altitude",value:Number.isFinite(d.altitudeM)?`${d.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:fe(d)},{label:"Battery",value:Number.isFinite(d.batteryPct)?`${Math.round(d.batteryPct)} %`:"Unavailable"}]:[{label:"Altitude",value:"Unavailable"},{label:"Attitude",value:"Unavailable"},{label:"Battery",value:"Unavailable"}],y=me(f),v=[{label:"Telemetry link",value:e?.link==="connected"?"Connected (fixture)":"Offline (fixture)"},{label:"Sample age",value:h.ageLabel},{label:"Wi-Fi signal",value:d&&Number.isFinite(d.rssiDbm)?`${Math.round(d.rssiDbm)} dBm (fixture)`:"Unavailable"},{label:"Board uptime",value:d?`${Y(d.uptimeMs)} (fixture)`:"Unavailable"}];return{isFixture:u,sourceBanner:A,scenarioLabel:u?e.scenarioLabel??e.scenarioId??"Fixture":"No fixture",note:u?e.note??"":"",state:f,current:f==="fresh",stateLabel:m[f],stateDetail:h.reason,ageLabel:h.ageLabel,connection:{title:"CONNECTION HEALTH \u2014 SYNTHETIC FIXTURE",subtitle:"Fixture link status only; not a measured gateway or board link",caption:y,state:f,current:f==="fresh",items:v},sampleTimestampLabel:d&&Number.isFinite(d.sampledAt)?new Date(d.sampledAt).toISOString():"Unavailable",diagnostics:{title:"Device diagnostics (fixture)",subtitle:"Uptime, Wi-Fi signal, and free memory \u2014 synthetic values, not a board",caption:y,items:g},simulation:{title:"Simulated flight (fixture)",subtitle:"Altitude, attitude, and battery \u2014 synthetic flight data, no motors",caption:y,items:x},footer:"Fixture clock runs in this browser only. No commands are sent, no network requests are made, and no hardware is controlled."}}var ge="clawcopter.estimator.v1",be="clawcopter.diagnostics.v1",he="esp-drone-sensfusion6",_e=new Set(["ground","takeoff","hover","land"]),ye=new Set(["no-auth","setup-code","device-token","shared-token","gateway-password","invalid"]),H=["info","status","wifi","estimator","diagnostics"];function T(e){return e!==null&&typeof e=="object"&&!Array.isArray(e)}function S(e){return typeof e=="number"&&Number.isFinite(e)}function C(e){return Number.isInteger(e)&&e>=0}function J(e){return!(!T(e)||e.estimator!==he||typeof e.estimatorReady!="boolean"||typeof e.commanderReady!="boolean"||!S(e.yawDeg)||!S(e.rollDeg)||!S(e.pitchDeg)||!S(e.altitudeM)||e.altitudeM<0||e.altitudeM>1.2||!_e.has(e.phase)||!C(e.samples)||!C(e.missedDeadlines))}function ve(e){return!T(e)||e.schema!==ge||e.simulated!==!0||e.motorOutputs!==!1?!1:J(e)}function ee(e){if(!T(e)||e.schema!==be||e.simulated!==!0||e.motorOutputs!==!1)return!1;let t=e.device;if(!T(t)||typeof t.deviceId!="string"||t.deviceId.length===0||typeof t.modelIdentifier!="string"||t.modelIdentifier.length===0||typeof t.displayName!="string"||t.displayName.length===0)return!1;let r=e.real;return!T(r)||typeof r.wifi!="boolean"||typeof r.gateway!="boolean"||!S(r.uptimeMs)||r.uptimeMs<0||!C(r.freeHeapBytes)||!C(r.minFreeHeapBytes)||r.rssiDbm!==null&&!S(r.rssiDbm)||!ye.has(r.gatewayAuth)?!1:J(e.simulation)}function xe(e){if(!T(e))return!1;for(let t of["deviceName","modelIdentifier","systemName","systemVersion","appVersion","appBuild","locale"])if(typeof e[t]!="string")return!1;return e.deviceName.length===0||e.modelIdentifier.length===0||e.systemVersion.length===0?!1:e.systemName==="ESP-IDF"&&e.locale==="en-US"}function we(e){if(!T(e)||!S(e.uptimeSeconds)||e.uptimeSeconds<0||!T(e.network)||!["satisfied","unsatisfied"].includes(e.network.status)||!T(e.thermal)||e.thermal.state!=="nominal"||!T(e.battery)||e.battery.level!==null||e.battery.state!=="unknown"||e.battery.lowPowerModeEnabled!==!1||!T(e.storage))return!1;for(let t of["totalBytes","freeBytes","usedBytes"])if(!S(e.storage[t])||e.storage[t]<0)return!1;return!0}function Ae(e){if(!T(e)||typeof e.connected!="boolean"||e.rssi!==null&&!S(e.rssi))return!1;for(let t of["ip","netmask","gateway"])if(e[t]!==void 0&&typeof e[t]!="string")return!1;return!(e.authMode!==void 0&&typeof e.authMode!="string")}var Se={info:xe,status:we,wifi:Ae,estimator:ve,diagnostics:ee};function Ee(e,t){if(e==="estimator")return C(t.samples)?t.samples:void 0;if(e==="diagnostics")return C(t.simulation?.samples)?t.simulation.samples:void 0}function te({freshnessTtlMs:e=2e3}={}){let t={info:null,status:null,wifi:null,estimator:null,diagnostics:null},r="initial",a=null,n=null,i=[];function s(){return!1}function u(f,h){r="offline";for(let g of H)t[g]&&(t[g].forcedStale=!0,t[g].sampleAdvancedAt!==void 0&&(t[g].simulationInvalidated=!0));a=typeof f=="string"&&f.trim()?f.trim():"Telemetry request failed",n=h}function p(f,h){if(!T(f)||f.online!==!0)return i=[],u(T(f)&&f.online===!1?"Telemetry reports the board offline":"Telemetry response is offline or malformed",h),!1;r="online";let g=0,x=0,y=0,v=[],_=!1,b="diagnostics"in f&&f.diagnostics!==null&&f.diagnostics!==void 0?f.diagnostics:null;if(b!==null&&ee(b)&&t.diagnostics){let o=t.diagnostics.payload,c=o?.device?.deviceId,E=b.device?.deviceId,w=o?.real?.uptimeMs,F=b.real?.uptimeMs;(typeof c=="string"&&c!==E||S(w)&&S(F)&&F<w)&&(_=!0)}if(_)for(let o of H)t[o]=null;for(let o of H){if(!(o in f)){y+=1;continue}let c=f[o];if(c==null){y+=1;continue}let E=Se[o];if(!E(c)){x+=1,v.push(o);continue}let w=Ee(o,c),F=t[o],M,I=!1;if(w!==void 0)if(F&&Number.isInteger(F.samples)&&Number.isFinite(F.sampleAdvancedAt)&&w===F.samples)M=F.sampleAdvancedAt,I=F.simulationInvalidated===!0;else if(F&&Number.isInteger(F.samples)&&w<F.samples){x+=1,v.push(o);continue}else M=h,I=!1;t[o]={payload:c,receivedAt:h,samples:w,sampleAdvancedAt:M,simulationInvalidated:I},g+=1}return i=v,g>0?(a=null,n=null,!0):x>0?(a="Malformed or unsupported telemetry payload rejected",s()):(y>0&&(a="No telemetry payloads returned"),!1)}function m(f,h){let g=t[f];if(!g)return null;let x=Math.max(0,h-g.receivedAt),y=Number.isFinite(g.sampleAdvancedAt)?Math.max(0,h-g.sampleAdvancedAt):x;return{payload:g.payload,receivedAt:g.receivedAt,ageMs:x,fresh:!g.forcedStale&&x<=e,sampleAgeMs:y,sampleFresh:Number.isFinite(g.sampleAdvancedAt)&&!g.simulationInvalidated&&y<=e}}function d(f){let h=f.filter(Boolean);return h.length===0?r==="offline"?"offline":"unavailable":r==="offline"?"offline":r!=="online"?"unavailable":h.every(g=>g.fresh)?"fresh":"stale"}function A(f){let h=m("info",f),g=m("status",f),x=m("wifi",f),y=m("estimator",f),v=m("diagnostics",f),_=[h,g,x,v],b=d(_),o=y,c=y?"estimator":null;!o&&v&&(o=v,c="diagnostics.simulation");let E=o?{fresh:o.sampleFresh,sampleAgeMs:o.sampleAgeMs}:null,w=d([E]),F=_.some(Boolean)||!!o,M;r==="offline"?M="offline":!F||r!=="online"?M="unavailable":b==="fresh"&&w==="fresh"?M="fresh":M="stale";let I=[h,g,x,y,v].filter(Boolean).reduce((N,L)=>Math.max(N,L.receivedAt),null);return{linkState:r,state:M,freshnessTtlMs:e,board:{state:b,info:h?.payload??null,status:g?.payload??null,wifi:x?.payload??null,diagnostics:v?.payload??null,ageMs:_.filter(Boolean).length?Math.max(..._.filter(Boolean).map(N=>N.ageMs)):null},simulation:{state:w,source:c,payload:o?.payload??null,ageMs:E?.sampleAgeMs??null},lastValidAt:I,lastFailureReason:a,lastFailureAt:n,rejectedKeys:i}}return{applyResponse:p,markFailure:u,snapshot:A}}function P(e){return Number.isFinite(e)?e<1e3?`${(e/1e3).toFixed(1)} s`:`${Math.round(e/1e3)} s`:"unknown age"}function Fe(e){if(!S(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),a=Math.floor(t%3600/60),n=t%60;return r>0?`${r} h ${String(a).padStart(2,"0")} min ${String(n).padStart(2,"0")} s`:`${a} min ${String(n).padStart(2,"0")} s`}function j(e){return S(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function De(e){return!S(e)||e<0?"Unavailable":`${(e/1024).toFixed(1)} KiB`}function $(e){return S(e)?e:null}function B(e,t="Yes",r="No"){return e===!0?t:e===!1?r:"Unavailable"}function Te(e){return e==="fresh"?"Current board reading":e==="stale"?"Frozen last board reading \u2014 not current":e==="offline"?"Last known board reading \u2014 offline":"Unavailable \u2014 no board telemetry"}function Me(e){return e==="fresh"?"Current synthetic estimator reading":e==="stale"?"Frozen last simulated reading \u2014 not current":e==="offline"?"Last known simulated reading \u2014 offline":"Unavailable \u2014 no estimator telemetry"}function Ie(e){return e==="fresh"?"LIVE \xB7 FRESH":e==="stale"?"STALE \u2014 FROZEN":e==="offline"?"OFFLINE \u2014 LAST KNOWN":"UNAVAILABLE \u2014 NO TELEMETRY"}function re(e,t){let{board:r,simulation:a}=e,n=r.info,i=r.status,s=r.wifi,u=r.diagnostics,p=u?.real??null,m=typeof n?.deviceName=="string"&&n.deviceName?n.deviceName:typeof u?.device?.displayName=="string"?u.device.displayName:"Unavailable",d=typeof u?.device?.deviceId=="string"?u.device.deviceId:"Unavailable",A=typeof n?.modelIdentifier=="string"?n.modelIdentifier:typeof u?.device?.modelIdentifier=="string"?u.device.modelIdentifier:"Unavailable",f=typeof n?.systemVersion=="string"?`${n.systemName??"ESP-IDF"} ${n.systemVersion}`:"Unavailable",h=S(p?.uptimeMs)?p.uptimeMs:S(i?.uptimeSeconds)?i.uptimeSeconds*1e3:null,g=S(s?.rssi)?s.rssi:S(p?.rssiDbm)?p.rssiDbm:null,x=typeof s?.connected=="boolean"?s.connected:typeof p?.wifi=="boolean"?p.wifi:null,y=i?.network?.status,v=i?.thermal?.state,_=[{label:"Device",value:m},{label:"Identity",value:`${d} \xB7 ${A}`},{label:"System",value:f},{label:"Uptime",value:Fe(h)},{label:"Wi-Fi",value:x===!0?"Connected":x===!1?"Disconnected":"Unavailable"},{label:"RSSI",value:g===null?"Unavailable":`${Math.round(g)} dBm`},{label:"Free heap",value:De($(p?.freeHeapBytes))},{label:"Gateway",value:p?B(p.gateway,"Connected","Disconnected"):"Unavailable"}];typeof y=="string"&&_.push({label:"Network",value:y}),typeof v=="string"&&_.push({label:"Thermal",value:v}),n?.appVersion&&_.push({label:"App",value:`${n.appVersion}${n.appBuild?` \xB7 ${n.appBuild}`:""}`});let b=a.payload,o=T(b?.simulation)?b.simulation:T(b)?b:null,c=[{label:"Phase",value:typeof o?.phase=="string"?o.phase:"Unavailable"},{label:"Altitude",value:S(o?.altitudeM)?`${o.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:o?`roll ${j(o.rollDeg)} \xB7 pitch ${j(o.pitchDeg)} \xB7 yaw ${j(o.yawDeg)}`:"Unavailable"},{label:"Estimator ready",value:B(o?.estimatorReady,"Ready","Not ready")},{label:"Commander ready",value:B(o?.commanderReady,"Ready","Not ready")},{label:"Samples",value:C(o?.samples)?String(o.samples):"Unavailable"},{label:"Missed deadlines",value:C(o?.missedDeadlines)?String(o.missedDeadlines):"Unavailable"},{label:"Battery",value:"Not reported by v1"}],w={available:!!(o&&S(o.altitudeM)&&S(o.rollDeg)&&S(o.pitchDeg)&&S(o.yawDeg)),state:a.state,current:a.state==="fresh",source:a.source,phase:typeof o?.phase=="string"?o.phase:null,altitudeM:$(o?.altitudeM),rollDeg:$(o?.rollDeg),pitchDeg:$(o?.pitchDeg),yawDeg:$(o?.yawDeg),estimatorReady:typeof o?.estimatorReady=="boolean"?o.estimatorReady:null,animating:a.state==="fresh"&&o?.estimatorReady!==!1&&typeof o?.phase=="string"&&o.phase!=="ground"},F=r.ageMs,M=a.ageMs,I,N;e.state==="fresh"?(I="LIVE TELEMETRY \u2014 read-only poll of clawcopter.telemetry",N="Board diagnostics and simulated estimator are fresh."):e.state==="stale"?(I="STALE TELEMETRY \u2014 readings frozen, not current",N="At least one displayed source is stale or unavailable; values are not current."):e.state==="offline"?(I="OFFLINE \u2014 last known readings are frozen, not current",N=e.lastFailureReason??"The telemetry request failed or the board is offline; no data was substituted."):(I="UNAVAILABLE \u2014 waiting for valid live telemetry",N=e.lastFailureReason??"No valid telemetry payload has been received; no fixture data is substituted.");let L=e.state,ce=e.linkState==="online"?"Online":e.linkState==="offline"?"Offline":"Waiting",de={title:"CONNECTION HEALTH \u2014 LIVE LINK",subtitle:"Gateway poll status, board link, and ESP32 network health",caption:L==="fresh"?"Current live connection health":L==="stale"?"Frozen connection health \u2014 not current":L==="offline"?"Last known connection health \u2014 offline":"Unavailable \u2014 no live link telemetry",state:L,current:L==="fresh",items:[{label:"Gateway poll",value:L==="fresh"?"Healthy \u2014 fresh telemetry":L==="stale"?"Degraded \u2014 no recent completion":L==="offline"?"Down \u2014 request failed or link lost":"Waiting for first valid response"},{label:"Board link",value:ce},{label:"Wi-Fi",value:x===!0?"Connected":x===!1?"Disconnected":"Unavailable"},{label:"Signal",value:g===null?"Unavailable":`${Math.round(g)} dBm`},{label:"Gateway reachable",value:p?B(p.gateway,"Yes","No"):"Unavailable"},{label:"Gateway auth",value:typeof p?.gatewayAuth=="string"?p.gatewayAuth:"Unavailable"},{label:"Last failure",value:e.lastFailureReason??"None"}]};return{mode:"live",isFixture:!1,state:e.state,current:e.state==="fresh",stateLabel:Ie(e.state),stateDetail:N,banner:I,lastFailureReason:e.lastFailureReason,rejectedKeys:e.rejectedKeys??[],connection:de,board:{title:"BOARD DIAGNOSTICS \u2014 REAL",subtitle:"Reported by the board; distinct from synthetic flight data",caption:Te(r.state),state:r.state,current:r.state==="fresh",ageLabel:P(F),items:_},simulation:{title:"SIMULATED FLIGHT \u2014 SYNTHETIC",subtitle:"Estimator driven by injected sensor data; no motor outputs",caption:Me(a.state),state:a.state,current:a.state==="fresh",ageLabel:P(M),sourceLabel:a.source==="estimator"?"Source: clawcopter.estimator":a.source==="diagnostics.simulation"?"Source: diagnostics.simulation":"Source: unavailable",items:c},graphic:w,sampleAgeLabel:P(Math.max(F??-1,M??-1)>=0?Math.max(F??0,M??0):null),footer:"Read-only poll every 1 s with a 2 s freshness window. Stale, offline, or malformed responses are never replaced with fixtures."}}var Ne="clawcopter",Le="clawcopter-telemetry",W=3e3,Ce=500,ke="clawcopter.telemetry",Re="data-clawcopter-widget-style",$e=`
.cc-telemetry {
  --cc-bg: var(--card, #ffffff);
  --cc-fg: var(--card-foreground, #111827);
  --cc-muted: var(--muted-foreground, #4b5563);
  --cc-border: var(--border, #d1d5db);
  --cc-soft: var(--muted, #f3f4f6);
  --cc-accent: #0f766e;
  --cc-sim: #b45309;
  color: var(--cc-fg);
  background: var(--cc-bg);
  border: 1px solid var(--cc-border);
  border-radius: 12px;
  padding: 16px;
  display: grid;
  gap: 12px;
  font: inherit;
  line-height: 1.4;
}
.cc-telemetry * { box-sizing: border-box; }
.cc-telemetry__eyebrow {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--cc-muted);
  text-transform: uppercase;
}
.cc-telemetry__title { margin: 2px 0 0; font-size: 1.1rem; }
.cc-telemetry__banner {
  padding: 8px 10px;
  border: 2px dashed var(--cc-accent);
  border-radius: 8px;
  background: #f0fdfa;
  color: #134e4a;
  font-size: 0.82rem;
  font-weight: 700;
}
.cc-telemetry[data-mode="fixture"] .cc-telemetry__banner {
  border-color: #b45309;
  background: #fffbeb;
  color: #78350f;
}
.cc-telemetry__controls { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; }
.cc-telemetry__control { display: grid; gap: 4px; font-size: 0.78rem; color: var(--cc-muted); }
.cc-telemetry__select {
  font: inherit;
  color: inherit;
  background: var(--cc-bg);
  border: 1px solid var(--cc-border);
  border-radius: 6px;
  padding: 6px 8px;
  max-width: 100%;
}
.cc-telemetry__status {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--cc-border);
  background: var(--cc-soft);
  font-size: 0.84rem;
}
.cc-telemetry__status[data-state="fresh"] { border-color: #15803d; background: #f0fdf4; color: #14532d; }
.cc-telemetry__status[data-state="stale"] { border-color: #a16207; background: #fefce8; color: #713f12; }
.cc-telemetry__status[data-state="offline"] { border-color: #b91c1c; background: #fef2f2; color: #7f1d1d; }
.cc-telemetry__status[data-state="unavailable"] { border-color: #6b7280; background: #f9fafb; color: #374151; }
.cc-telemetry__state-label { display: block; font-weight: 800; letter-spacing: 0.04em; }
.cc-telemetry__state-detail { display: block; margin-top: 2px; }
.cc-telemetry__hero {
  display: grid;
  grid-template-columns: minmax(190px, 0.9fr) minmax(190px, 1.1fr);
  gap: 12px;
  align-items: stretch;
}
@media (max-width: 560px) {
  .cc-telemetry__hero { grid-template-columns: 1fr; }
}
.cc-telemetry__graphic {
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 10px;
  background:
    radial-gradient(circle at 50% 28%, rgba(13, 148, 136, 0.14), transparent 60%),
    var(--cc-soft);
  display: grid;
  gap: 4px;
  min-width: 0;
}
.cc-telemetry__graphic[data-available="false"] { opacity: 0.72; }
.cc-telemetry__graphic-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--cc-muted);
}
.cc-telemetry__graphic-badge {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid currentColor;
  color: var(--cc-muted);
  font-size: 0.64rem;
}
.cc-telemetry__graphic[data-state="fresh"] .cc-telemetry__graphic-badge { color: #15803d; }
.cc-telemetry__graphic[data-state="stale"] .cc-telemetry__graphic-badge { color: #a16207; }
.cc-telemetry__graphic[data-state="offline"] .cc-telemetry__graphic-badge { color: #b91c1c; }
.cc-drone { width: 100%; height: auto; display: block; max-height: 190px; }
.cc-drone__arm { stroke: #334155; stroke-width: 8; stroke-linecap: round; }
.cc-drone__arm-edge { stroke: #94a3b8; stroke-width: 2; stroke-linecap: round; }
.cc-drone__motor { fill: #1e293b; stroke: #0f172a; stroke-width: 2; }
.cc-drone__hub { fill: #e2e8f0; }
.cc-drone__body { fill: #0f766e; stroke: #115e59; stroke-width: 3; }
.cc-drone__canopy { fill: #14b8a6; }
.cc-drone__nose { fill: #f59e0b; }
.cc-drone__camera { fill: #0f172a; }
.cc-drone__lens { fill: #38bdf8; }
.cc-drone__prop { fill: rgba(15, 118, 110, 0.22); stroke: rgba(15, 118, 110, 0.65); stroke-width: 2; transform-box: fill-box; transform-origin: center; }
.cc-drone__shadow { fill: rgba(15, 23, 42, 0.22); }
.cc-telemetry__graphic[data-animating="true"] .cc-drone__prop { animation: cc-drone-spin 0.42s linear infinite; }
.cc-telemetry__graphic[data-animating="true"] .cc-drone__prop--b { animation-direction: reverse; animation-duration: 0.36s; }
.cc-telemetry__graphic[data-animating="false"] .cc-drone__prop { animation: none; }
@keyframes cc-drone-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .cc-telemetry__graphic[data-animating="true"] .cc-drone__prop { animation: none; }
}
.cc-telemetry__graphic-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.cc-telemetry__chip {
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--cc-border);
  background: var(--cc-bg);
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
}
.cc-telemetry__graphic-note { margin: 0; font-size: 0.68rem; color: var(--cc-muted); }
.cc-telemetry__groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}
.cc-telemetry__group {
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 12px;
  background: var(--cc-soft);
  min-width: 0;
}
.cc-telemetry__group[data-current="false"] { opacity: 0.86; border-style: dashed; }
.cc-telemetry__group--sim { border-left: 4px solid var(--cc-sim); }
.cc-telemetry__group--board { border-left: 4px solid var(--cc-accent); }
.cc-telemetry__group h4 { margin: 0; font-size: 0.88rem; letter-spacing: 0.02em; }
.cc-telemetry__group-subtitle { margin: 3px 0 10px; color: var(--cc-muted); font-size: 0.75rem; }
.cc-telemetry__caption {
  margin: 0 0 8px;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--cc-muted);
}
.cc-telemetry__readings { margin: 0; display: grid; gap: 8px; }
.cc-telemetry__reading { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
.cc-telemetry__reading dt { color: var(--cc-muted); font-size: 0.8rem; }
.cc-telemetry__reading dd { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
.cc-telemetry__note { margin: 0; font-size: 0.78rem; color: var(--cc-muted); }
.cc-telemetry__meta { margin: 0; color: var(--cc-muted); font-size: 0.76rem; }
.cc-telemetry__footer { margin: 0; font-size: 0.72rem; color: var(--cc-muted); }
.cc-telemetry__connection {
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--cc-soft);
  display: grid;
  gap: 6px;
}
.cc-telemetry__connection[data-state="offline"] { border-color: #b91c1c; }
.cc-telemetry__connection[data-state="stale"] { border-color: #a16207; }
.cc-telemetry__connection-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
}
.cc-telemetry__connection-title {
  margin: 0;
  font-size: 0.76rem;
  font-weight: 800;
  letter-spacing: 0.06em;
}
.cc-telemetry__connection-caption { margin: 0; font-size: 0.7rem; color: var(--cc-muted); }
.cc-telemetry__connection-list {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 6px 12px;
}
.cc-telemetry__connection-list .cc-telemetry__reading { justify-content: space-between; }
.cc-telemetry__graphic,
.cc-telemetry__instruments,
.cc-telemetry__camera {
  --cc-hud-bg: #06141b;
  --cc-hud-line: rgba(56, 189, 248, 0.28);
  --cc-hud-fg: #d1fae5;
  --cc-hud-muted: #8ab4c2;
  --cc-hud-accent: #34d399;
  color: var(--cc-hud-fg);
  background:
    linear-gradient(rgba(56, 189, 248, 0.05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(56, 189, 248, 0.05) 1px, transparent 1px),
    radial-gradient(circle at 50% 20%, rgba(13, 148, 136, 0.28), transparent 62%),
    var(--cc-hud-bg);
  background-size: 18px 18px, 18px 18px, auto, auto;
  border-color: var(--cc-hud-line);
}
.cc-telemetry__graphic-head,
.cc-telemetry__instruments-head,
.cc-telemetry__camera-head { color: var(--cc-hud-muted); }
.cc-telemetry__graphic-badge,
.cc-telemetry__instruments-badge,
.cc-telemetry__camera-badge { color: var(--cc-hud-muted); background: rgba(6, 20, 27, 0.72); }
.cc-telemetry__graphic-chips .cc-telemetry__chip {
  color: var(--cc-hud-fg);
  background: rgba(6, 20, 27, 0.72);
  border-color: var(--cc-hud-line);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.cc-telemetry__graphic-note { color: var(--cc-hud-muted); }
.cc-telemetry__instruments {
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 10px;
  padding: 10px;
  display: grid;
  gap: 8px;
  min-width: 0;
}
.cc-telemetry__instruments-head,
.cc-telemetry__camera-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.cc-telemetry__instruments-badge,
.cc-telemetry__camera-badge {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid currentColor;
  font-size: 0.64rem;
  white-space: nowrap;
}
.cc-telemetry__instruments[data-state="fresh"] .cc-telemetry__instruments-badge { color: #34d399; }
.cc-telemetry__instruments[data-state="stale"] .cc-telemetry__instruments-badge { color: #fbbf24; }
.cc-telemetry__instruments[data-state="offline"] .cc-telemetry__instruments-badge { color: #f87171; }
.cc-telemetry__instruments[data-available="false"] { opacity: 0.78; }
.cc-telemetry__instrument-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 700px) {
  .cc-telemetry__instrument-grid { grid-template-columns: 1fr; }
}
.cc-telemetry__instrument {
  margin: 0;
  padding: 10px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 8px;
  background: rgba(6, 20, 27, 0.6);
  display: grid;
  gap: 6px;
  min-width: 0;
}
.cc-telemetry__instrument figcaption {
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: var(--cc-hud-muted, #8ab4c2);
}
.cc-telemetry__instrument-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 1.05rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--cc-hud-fg, #d1fae5);
}
.cc-telemetry__instrument-sub {
  font-size: 0.68rem;
  color: var(--cc-hud-muted, #8ab4c2);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.cc-altitude-tape {
  position: relative;
  height: 46px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 5px;
  background:
    repeating-linear-gradient(
      to top,
      transparent 0,
      transparent 8px,
      rgba(138, 180, 194, 0.35) 8px,
      rgba(138, 180, 194, 0.35) 9px
    ),
    rgba(6, 20, 27, 0.7);
  overflow: hidden;
}
.cc-altitude-tape__marker {
  position: absolute;
  left: 4px;
  right: 4px;
  height: 2px;
  bottom: 0;
  background: #34d399;
  box-shadow: 0 0 8px rgba(52, 211, 153, 0.8);
}
.cc-heading-strip {
  position: relative;
  height: 46px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 5px;
  background: rgba(6, 20, 27, 0.7);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-around;
  font-size: 0.64rem;
  color: var(--cc-hud-muted, #8ab4c2);
}
.cc-heading-strip__marker {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 50%;
  width: 2px;
  background: #fbbf24;
  box-shadow: 0 0 8px rgba(251, 191, 36, 0.8);
}
.cc-attitude-horizon {
  position: relative;
  height: 46px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 5px;
  background: linear-gradient(
    to bottom,
    rgba(56, 189, 248, 0.35) 0 50%,
    rgba(120, 53, 15, 0.45) 50% 100%
  );
  overflow: hidden;
}
.cc-attitude-horizon__line {
  position: absolute;
  left: -20%;
  right: -20%;
  top: 50%;
  height: 2px;
  background: #f8fafc;
  box-shadow: 0 0 6px rgba(248, 250, 252, 0.8);
}
.cc-telemetry__camera {
  border: 1px dashed var(--cc-hud-line, var(--cc-border));
  border-radius: 10px;
  padding: 10px;
  display: grid;
  gap: 8px;
  min-width: 0;
}
.cc-telemetry__camera-frame {
  position: relative;
  min-height: 110px;
  aspect-ratio: 16 / 9;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 6px;
  background:
    repeating-linear-gradient(
      0deg,
      rgba(56, 189, 248, 0.06) 0,
      rgba(56, 189, 248, 0.06) 2px,
      transparent 2px,
      transparent 6px
    ),
    rgba(2, 8, 12, 0.85);
  display: grid;
  place-content: center;
  text-align: center;
  gap: 4px;
  padding: 12px;
  color: var(--cc-hud-muted, #8ab4c2);
}
.cc-telemetry__camera-title {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.76rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--cc-hud-fg, #d1fae5);
}
.cc-telemetry__camera-sub { font-size: 0.68rem; max-width: 34ch; }
`;function l(e,t,r,a){let n=e.createElement(t);return r&&(n.className=r),a!==void 0&&(n.textContent=a),n}function D(e,t,r={}){let a=e.createElementNS("http://www.w3.org/2000/svg",t);for(let[n,i]of Object.entries(r))a.setAttribute(n,String(i));return a}function Ue(e){let t=l(e,"div","cc-telemetry__status");t.setAttribute("role","status"),t.setAttribute("aria-live","polite");let r=l(e,"span","cc-telemetry__state-label"),a=l(e,"span","cc-telemetry__state-detail");return t.append(r,a),{status:t,label:r,detail:a}}function ie(e,t){e.status.setAttribute("data-state",t.state),e.label.textContent=t.stateLabel,e.detail.textContent=t.stateDetail}function ne(e,t,r){let a=l(e,"section",`cc-telemetry__group ${r??""}`.trim());a.setAttribute("aria-labelledby",t);let n=l(e,"h4");n.id=t;let i=l(e,"p","cc-telemetry__group-subtitle"),s=l(e,"p","cc-telemetry__caption"),u=l(e,"dl","cc-telemetry__readings");return a.append(n,i,s,u),{group:a,title:n,subtitle:i,caption:s,list:u}}function z(e,t){e.group.setAttribute("data-current",String(!!t.current)),e.group.setAttribute("data-state",t.state??(t.current?"fresh":"stale")),e.title.textContent=t.title,e.subtitle.textContent=t.subtitle,e.caption.textContent=t.sourceLabel?`${t.caption} \xB7 ${t.sourceLabel}`:t.caption;let r=t.items.map(a=>{let n=e.list.ownerDocument,i=l(n,"div","cc-telemetry__reading"),s=l(n,"dt",null,a.label),u=l(n,"dd",null,a.value);return i.append(s,u),i});e.list.replaceChildren(...r)}function Oe(e,t){let r=l(e,"section","cc-telemetry__connection");r.setAttribute("aria-labelledby",t);let a=l(e,"div","cc-telemetry__connection-head"),n=l(e,"h4","cc-telemetry__connection-title");n.id=t;let i=l(e,"p","cc-telemetry__connection-caption");a.append(n,i);let s=l(e,"dl","cc-telemetry__connection-list");return r.append(a,s),{panel:r,title:n,caption:i,list:s}}function oe(e,t){e.panel.setAttribute("data-state",t.state),e.panel.setAttribute("data-current",String(!!t.current)),e.title.textContent=t.title,e.caption.textContent=t.caption;let r=e.list.ownerDocument,a=t.items.map(n=>{let i=l(r,"div","cc-telemetry__reading"),s=l(r,"dt",null,n.label),u=l(r,"dd",null,n.value);return i.append(s,u),i});e.list.replaceChildren(...a)}function Be(e){let t=l(e,"section","cc-telemetry__instruments");t.setAttribute("role","group"),t.setAttribute("aria-label","Simulated flight instruments");let r=l(e,"div","cc-telemetry__instruments-head"),a=l(e,"span",null,"FLIGHT INSTRUMENTS \u2014 SIMULATED"),n=l(e,"span","cc-telemetry__instruments-badge","SYNTHETIC");r.append(a,n);let i=l(e,"div","cc-telemetry__instrument-grid"),s=l(e,"figure","cc-telemetry__instrument");s.setAttribute("data-instrument","altitude");let u=l(e,"figcaption",null,"ALTITUDE"),p=l(e,"div","cc-telemetry__instrument-value","\u2014"),m=l(e,"div","cc-telemetry__instrument-sub","Aircraft altitude, metres"),d=l(e,"div","cc-altitude-tape"),A=l(e,"div","cc-altitude-tape__marker");d.append(A),s.append(u,p,m,d);let f=l(e,"figure","cc-telemetry__instrument");f.setAttribute("data-instrument","heading");let h=l(e,"figcaption",null,"HEADING"),g=l(e,"div","cc-telemetry__instrument-value","\u2014"),x=l(e,"div","cc-telemetry__instrument-sub","Yaw, magnetic north 000\xB0"),y=l(e,"div","cc-heading-strip");for(let F of["N","E","S","W"])y.append(l(e,"span",null,F));let v=l(e,"div","cc-heading-strip__marker");y.append(v),f.append(h,g,x,y);let _=l(e,"figure","cc-telemetry__instrument");_.setAttribute("data-instrument","attitude");let b=l(e,"figcaption",null,"ATTITUDE"),o=l(e,"div","cc-telemetry__instrument-value","\u2014"),c=l(e,"div","cc-telemetry__instrument-sub","Roll and pitch, degrees"),E=l(e,"div","cc-attitude-horizon"),w=l(e,"div","cc-attitude-horizon__line");return E.append(w),_.append(b,o,c,E),i.append(s,f,_),t.append(r,i),{panel:t,headTitle:a,badge:n,altitude:s,altitudeValue:p,altitudeSub:m,altitudeMarker:A,heading:f,headingValue:g,headingSub:x,headingMarker:v,attitude:_,attitudeValue:o,attitudeSub:c,attitudeLine:w}}function ze(e){let t=(e%360+360)%360;return t===360?0:t}function G(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function le(e,t){let r=!!t.available,a=e.panel;if(a.setAttribute("data-available",String(r)),a.setAttribute("data-state",t.state),a.setAttribute("data-current",String(!!t.current)),e.badge.textContent=t.fixture?"FIXTURE \xB7 SYNTHETIC":t.state==="fresh"?"SYNTHETIC \xB7 CURRENT":t.state==="stale"?"SYNTHETIC \xB7 FROZEN":t.state==="offline"?"SYNTHETIC \xB7 OFFLINE":"SYNTHETIC \xB7 UNAVAILABLE",e.headTitle.textContent=t.fixture?"FLIGHT INSTRUMENTS \u2014 FIXTURE (SYNTHETIC)":"FLIGHT INSTRUMENTS \u2014 SIMULATED",r){let n=k(t.altitudeM??0,0,1.2),i=t.rollDeg??0,s=k(t.pitchDeg??-45,45,45),u=ze(t.yawDeg??0),p=n/1.2*100,m=u/360*100;e.altitudeValue.textContent=`${t.altitudeM.toFixed(2)} m`,e.altitudeSub.textContent=`Aircraft altitude \xB7 ${p.toFixed(0)}% of 1.2 m range`,e.altitudeMarker.setAttribute("style",`bottom: ${p.toFixed(1)}%`),e.altitude.setAttribute("data-altitude-m",t.altitudeM.toFixed(2)),e.headingValue.textContent=`${String(Math.round(u)%360).padStart(3,"0")}\xB0`,e.headingSub.textContent=`Yaw ${G(t.yawDeg??0)} normalized to compass heading`,e.headingMarker.setAttribute("style",`left: ${k(m,4,96).toFixed(1)}%`),e.heading.setAttribute("data-heading-deg",u.toFixed(1)),e.attitudeValue.textContent=`Roll ${G(i)} \xB7 Pitch ${G(t.pitchDeg??0)}`,e.attitudeSub.textContent=`Assumed horizon \xB7 ${Math.abs(i)<=10?"within \xB110\xB0 roll":"steep roll"}`,e.attitudeLine.setAttribute("style",`transform: rotate(${k(i,-45,45).toFixed(1)}deg) translateY(${(k(s,-45,45)*.35).toFixed(1)}px)`),e.attitude.setAttribute("data-roll-deg",i.toFixed(1)),e.attitude.setAttribute("data-pitch-deg",s.toFixed(1)),a.setAttribute("aria-label",`Simulated flight instruments: altitude ${t.altitudeM.toFixed(2)} metres, heading ${String(Math.round(u)%360).padStart(3,"0")} degrees, roll ${i.toFixed(1)} degrees, pitch ${s.toFixed(1)} degrees. Synthetic estimator data, not measured airframe flight.`)}else e.altitudeValue.textContent="\u2014",e.altitudeSub.textContent="No valid simulated altitude",e.altitudeMarker.setAttribute("style","bottom: 0%"),e.altitude.setAttribute("data-altitude-m","unavailable"),e.headingValue.textContent="\u2014",e.headingSub.textContent="No valid simulated heading",e.headingMarker.setAttribute("style","left: 50%"),e.heading.setAttribute("data-heading-deg","unavailable"),e.attitudeValue.textContent="\u2014",e.attitudeSub.textContent="No valid simulated attitude",e.attitudeLine.setAttribute("style","transform: none"),e.attitude.setAttribute("data-roll-deg","unavailable"),e.attitude.setAttribute("data-pitch-deg","unavailable"),a.setAttribute("aria-label","Simulated flight instruments unavailable because no valid estimator readings are present.")}function Ve(e,t){let r=l(e,"section","cc-telemetry__camera");r.setAttribute("aria-labelledby",t),r.setAttribute("data-reserved","true");let a=l(e,"div","cc-telemetry__camera-head"),n=l(e,"span",null,"CAMERA VIEWPORT \u2014 RESERVED");n.id=t;let i=l(e,"span","cc-telemetry__camera-badge","NO FEED");a.append(n,i);let s=l(e,"div","cc-telemetry__camera-frame");s.setAttribute("role","img"),s.setAttribute("aria-label","Reserved camera viewport. No camera footage is available.");let u=l(e,"div","cc-telemetry__camera-title","RESERVED FOR FUTURE CAMERA FOOTAGE"),p=l(e,"div","cc-telemetry__camera-sub","No video is available, replayed, or synthesized here. This space is reserved for future footage.");return s.append(u,p),r.append(a,s),{panel:r,headTitle:n,badge:i,frame:s,title:u,sub:p}}function He(e){let t=l(e,"div","cc-telemetry__graphic"),r=l(e,"div","cc-telemetry__graphic-head"),a=l(e,"span",null,"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN"),n=l(e,"span","cc-telemetry__graphic-badge");r.append(a,n);let i=D(e,"svg",{class:"cc-drone",viewBox:"0 0 260 190",role:"img"}),s=D(e,"defs"),u=D(e,"title");u.textContent="Simulated quadcopter graphic",s.append(u);let p=D(e,"ellipse",{class:"cc-drone__shadow",cx:130,cy:166,rx:48,ry:8}),m=D(e,"g",{class:"cc-drone__craft"});[[-48,-34],[48,-34],[-48,34],[48,34]].forEach(([y,v],_)=>{m.append(D(e,"line",{class:"cc-drone__arm",x1:0,y1:0,x2:y,y2:v}),D(e,"line",{class:"cc-drone__arm-edge",x1:0,y1:0,x2:y,y2:v}));let b=D(e,"g",{class:"cc-drone__motor-group",transform:`translate(${y} ${v})`});b.append(D(e,"circle",{class:"cc-drone__motor",cx:0,cy:0,r:10}),D(e,"circle",{class:"cc-drone__hub",cx:0,cy:0,r:4}),D(e,"ellipse",{class:`cc-drone__prop ${_%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6}),D(e,"ellipse",{class:`cc-drone__prop ${_%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6,transform:"rotate(90)"})),m.append(b)}),m.append(D(e,"path",{class:"cc-drone__nose",d:"M -9 -20 L 0 -34 L 9 -20 Z"}),D(e,"rect",{class:"cc-drone__body",x:-30,y:-21,width:60,height:42,rx:14}),D(e,"rect",{class:"cc-drone__canopy",x:-18,y:-14,width:36,height:13,rx:7}),D(e,"circle",{class:"cc-drone__camera",cx:0,cy:9,r:10}),D(e,"circle",{class:"cc-drone__lens",cx:0,cy:9,r:4})),i.append(p,m);let A=l(e,"div","cc-telemetry__graphic-chips"),f=l(e,"span","cc-telemetry__chip","Phase: \u2014"),h=l(e,"span","cc-telemetry__chip","Altitude: \u2014"),g=l(e,"span","cc-telemetry__chip","Attitude: \u2014");A.append(f,h,g);let x=l(e,"p","cc-telemetry__graphic-note");return t.append(r,i,A,x),{panel:t,headTitle:a,badge:n,svg:i,shadow:p,craft:m,phaseChip:f,altChip:h,attitudeChip:g,note:x}}function k(e,t,r){return Math.min(r,Math.max(t,e))}function se(e,t){let r=e.panel,a=!!t.available;r.setAttribute("data-available",String(a)),r.setAttribute("data-state",t.state),r.setAttribute("data-current",String(!!t.current)),r.setAttribute("data-animating",String(!!t.animating)),e.headTitle.textContent=t.headTitle,e.badge.textContent=t.state==="fresh"?"FRESH":t.state==="stale"?"FROZEN":t.state==="offline"?"OFFLINE":"UNAVAILABLE";let n=a?k(t.altitudeM??0,0,1.2):0,i=a?k(t.rollDeg??0,-45,45):0,s=a?k(t.pitchDeg??0,-45,45):0,u=a?t.yawDeg??0:0,p=130+i*.55,m=92+s*.55-n*14,d=a?1-n*.055:.86;e.craft.setAttribute("transform",`translate(${p.toFixed(1)} ${m.toFixed(1)}) rotate(${u.toFixed(1)}) scale(${d.toFixed(3)})`),e.craft.setAttribute("opacity",a?"1":"0.3"),e.shadow.setAttribute("rx",(a?50-n*10:44).toFixed(1)),e.shadow.setAttribute("ry",(a?8.5-n*1.5:7).toFixed(1)),e.shadow.setAttribute("opacity",(a?.3-n*.08:.18).toFixed(2)),a?(e.phaseChip.textContent=`Phase: ${t.phase??"unavailable"}`,e.altChip.textContent=`Altitude: ${t.altitudeM.toFixed(2)} m`,e.attitudeChip.textContent=`Roll ${t.rollDeg.toFixed(1)}\xB0 \xB7 Pitch ${t.pitchDeg.toFixed(1)}\xB0 \xB7 Yaw ${t.yawDeg.toFixed(0)}\xB0`,e.note.textContent=t.note,e.svg.setAttribute("aria-label",`Simulated quadcopter: ${t.phase??"unknown phase"}, altitude ${t.altitudeM.toFixed(2)} metres, roll ${t.rollDeg.toFixed(1)} degrees, pitch ${t.pitchDeg.toFixed(1)} degrees, yaw ${t.yawDeg.toFixed(1)} degrees. ${t.current?"Current estimator reading.":"Reading frozen and not current."}`)):(e.phaseChip.textContent="Phase: unavailable",e.altChip.textContent="Altitude: unavailable",e.attitudeChip.textContent="Attitude: unavailable",e.note.textContent=t.note,e.svg.setAttribute("aria-label","Simulated quadcopter graphic unavailable because no valid estimator readings are present."))}function Pe(e,{timeoutMs:t=W,signal:r}={}){return new Promise((a,n)=>{let i=!1,s,u=()=>{s!==void 0&&clearTimeout(s),r&&typeof r.removeEventListener=="function"&&r.removeEventListener("abort",m)},p=(d,A)=>{i||(i=!0,u(),d(A))},m=()=>{let d=new Error("Telemetry request aborted");d.code="ABORTED",p(n,d)};if(s=setTimeout(()=>{let d=new Error(`No telemetry completion within ${t} ms; request was not retried`);d.code="REQUEST_TIMEOUT",p(n,d)},t),r){if(r.aborted){m();return}typeof r.addEventListener=="function"&&r.addEventListener("abort",m,{once:!0})}Promise.resolve().then(()=>e.request(ke,{})).then(d=>p(a,d),d=>p(n,d instanceof Error?d:new Error(String(d))))})}function je(e){let t=e?.props?.widget?.props;return!!(t&&Object.prototype.hasOwnProperty.call(t,"fixture")&&t.fixture!==void 0&&t.fixture!==null)}function Ge(e,t){let r=l(e,"header"),a=l(e,"div","cc-telemetry__eyebrow","CLAWCOPTER \xB7 NATIVE DASHBOARD WIDGET"),n=l(e,"h3","cc-telemetry__title","Board telemetry & simulated flight");n.id=t,r.append(a,n);let i=l(e,"div","cc-telemetry__banner");i.setAttribute("role","note");let s=Ue(e),u=Oe(e,`${t}-connection`),p=l(e,"div","cc-telemetry__hero"),m=He(e),d=l(e,"div","cc-telemetry__groups"),A=ne(e,`${t}-board`,"cc-telemetry__group--board"),f=ne(e,`${t}-sim`,"cc-telemetry__group--sim");d.append(A.group,f.group),p.append(m.panel,d);let h=Be(e),g=Ve(e,`${t}-camera`),x=l(e,"p","cc-telemetry__note"),y=l(e,"p","cc-telemetry__meta"),v=l(e,"p","cc-telemetry__footer"),_=l(e,"section","cc-telemetry");return _.setAttribute("aria-labelledby",t),_.append(r,i,s.status,u.panel,p,h.panel,g.panel,x,y,v),{root:_,banner:i,status:s,connection:u,graphic:m,board:A,simulation:f,instruments:h,camera:g,note:x,meta:y,footer:v}}function qe(e,t,r,a,n){let i=!1,s=typeof n=="string"&&R(n)?n:X(),u=l(r,"div","cc-telemetry__controls"),p=l(r,"label","cc-telemetry__control","Fixture scenario"),m=l(r,"select","cc-telemetry__select");m.setAttribute("aria-label","Fixture scenario");for(let b of O){let o=r.createElement("option");o.value=b.id,o.textContent=b.label,m.append(o)}m.value=s,p.append(m),u.append(p),a.root.insertBefore?.(u,a.banner),typeof a.root.insertBefore!="function"&&(a.root.children.unshift(u),u.parent=a.root),a.root.setAttribute("data-mode","fixture"),a.root.setAttribute("data-fixture","true");let d=s,A=Date.now(),f=A,h=()=>A+(Date.now()-f),g=()=>{if(i)return;let b=h(),o=Q(d,b),c=Z(o,b);a.banner.textContent=c.sourceBanner,ie(a.status,c),oe(a.connection,c.connection),z(a.board,c.diagnostics),z(a.simulation,c.simulation);let E=R(d),w=o.sample;se(a.graphic,{available:!0,state:c.state,current:c.current,headTitle:"FIXTURE QUADCOPTER \u2014 LABELED SYNTHETIC",phase:E?.id==="fresh-hover"||E?.id==="stale-hover"||E?.id==="recovered-hover"?"hover":"ground",altitudeM:w.altitudeM,rollDeg:w.rollDeg,pitchDeg:w.pitchDeg,yawDeg:w.yawDeg,animating:c.current&&(E?.id==="fresh-hover"||E?.id==="recovered-hover"),note:`${U}. Graphic reacts only to synthetic fixture values.`}),le(a.instruments,{available:!0,fixture:!0,state:c.state,current:c.current,phase:E?.id==="fresh-hover"||E?.id==="stale-hover"||E?.id==="recovered-hover"?"hover":"ground",altitudeM:w.altitudeM,rollDeg:w.rollDeg,pitchDeg:w.pitchDeg,yawDeg:w.yawDeg}),a.note.textContent=`${c.scenarioLabel}. ${c.note}`,a.meta.textContent=`Fixture sample age: ${c.ageLabel} \xB7 Sample timestamp: ${c.sampleTimestampLabel} \xB7 No live telemetry requested`,a.footer.textContent=c.footer,a.root.setAttribute("data-state",c.state)},x=()=>{i||R(m.value)&&(d=m.value,A=Date.now(),f=A,g())};m.addEventListener("change",x);let y=setInterval(g,1e3),v=()=>{i||(i=!0,clearInterval(y),m.removeEventListener("change",x),a.root.remove())},_=t?.signal;return _&&typeof _.addEventListener=="function"&&(_.aborted?v():_.addEventListener("abort",v,{once:!0})),g(),{update(){},dispose:v}}function We(e,t,r,a){let n=t,i=!1,s=!1,u=0,p=null,m=te({freshnessTtlMs:2e3});a.root.setAttribute("data-mode","live"),a.root.setAttribute("data-fixture","false");let d=()=>{if(i)return;let b=Date.now(),o=m.snapshot(b),c=re(o,b);a.banner.textContent=c.banner,ie(a.status,c),oe(a.connection,c.connection),z(a.board,c.board),z(a.simulation,c.simulation),se(a.graphic,{available:c.graphic.available,state:c.graphic.state,current:c.graphic.current,headTitle:"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN",phase:c.graphic.phase,altitudeM:c.graphic.altitudeM,rollDeg:c.graphic.rollDeg,pitchDeg:c.graphic.pitchDeg,yawDeg:c.graphic.yawDeg,animating:c.graphic.animating,note:c.graphic.state==="fresh"?"Graphic follows available estimator readings; it never drives motors.":"Graphic frozen. No estimator extrapolation or fixture substitution."}),le(a.instruments,{available:c.graphic.available,fixture:!1,state:c.graphic.state,current:c.graphic.current,phase:c.graphic.phase,altitudeM:c.graphic.altitudeM,rollDeg:c.graphic.rollDeg,pitchDeg:c.graphic.pitchDeg,yawDeg:c.graphic.yawDeg});let E=o.rejectedKeys??[];a.note.textContent=E.length>0?`Rejected malformed payloads: ${E.join(", ")}. Retained valid data was not replaced.`:o.lastFailureReason&&o.state!=="fresh"?`Last request issue: ${o.lastFailureReason}`:"Live response fields: online, info, status, wifi, estimator, diagnostics. Each payload must be an object or null.",a.meta.textContent=`Freshness window: ${2e3/1e3} s (fresh through the inclusive boundary) \xB7 Poll: ${1e3/1e3} s \xB7 Request deadline: ${W/1e3} s \xB7 Sample age: ${c.sampleAgeLabel}`,a.footer.textContent=c.footer,a.root.setAttribute("data-state",c.state)},A=()=>{u+=1,p&&(p.abort(),p=null),s=!1},f=()=>{let b=n?.host?.connection;return b?b.connected!==!1&&b.canRead!==!1:!0},h=()=>{if(i)return;let b=n?.host;if(!b||typeof b.request!="function"){m.markFailure("Host request API is unavailable",Date.now()),d();return}if(!f()){s&&A(),m.markFailure("Gateway connection is offline or lacks read access",Date.now()),d();return}if(s)return;s=!0;let o=++u,c=typeof AbortController=="function"?new AbortController:null;p=c,Pe(b,{timeoutMs:W,signal:c?.signal}).then(w=>{i||o!==u||(m.applyResponse(w,Date.now()),d())},w=>{if(i||o!==u)return;let F=w?.code,M=F==="REQUEST_TIMEOUT"?"REQUEST_TIMEOUT: no completion by the 3000 ms deadline; request not retried":F==="ABORTED"?"Telemetry request cancelled":`Telemetry request failed: ${w?.message??"unknown error"}`;m.markFailure(M,Date.now()),d()}).finally(()=>{o===u&&(s=!1,p=null)})},g=setInterval(h,1e3),x=setInterval(d,Ce),y=n?.host?.subscribe?.(()=>{if(!i){if(!f()){s&&A(),m.markFailure("Gateway connection is offline or lacks read access",Date.now()),d();return}h(),d()}}),v=()=>{if(i)return;i=!0,clearInterval(g),clearInterval(x),A(),typeof y=="function"&&y();let b=n?.signal;b&&typeof b.removeEventListener=="function"&&b.removeEventListener("abort",v),a.root.remove()},_=n?.signal;return _&&typeof _.addEventListener=="function"&&(_.aborted?v():_.addEventListener("abort",v,{once:!0})),d(),i||h(),{update(b){i||(n=b,d())},dispose:v}}function Ye(e,t){let r=e.ownerDocument??t?.host?.document??globalThis.document;if(!r)throw new Error("ClawCopter widget requires a document to render");let a=r.createElement("style");a.setAttribute(Re,""),a.textContent=$e;let n=`cc-telemetry-title-${Math.random().toString(36).slice(2,10)}`,i=Ge(r,n);return e.append(a,i.root),je(t)?qe(e,t,r,i,t?.props?.widget?.props?.fixture):We(e,t,r,i)}var rt={id:Ne,activate(e){let t=e.ui.registerWidget({id:Le,label:"ClawCopter telemetry",mount(r,a){return Ye(r,a)}});return()=>{typeof t=="function"&&t()}}};export{Ne as PLUGIN_ID,W as REQUEST_TIMEOUT_MS,Le as WIDGET_ID,rt as default,Ye as mountWidget,Pe as requestWithDeadline};
