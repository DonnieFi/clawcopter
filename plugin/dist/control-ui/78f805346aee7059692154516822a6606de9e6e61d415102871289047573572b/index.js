var O="FIXTURE DATA \u2014 simulated board, no hardware connected",B=Object.freeze([Object.freeze({id:"fresh-hover",label:"Fresh fixture \u2014 simulated hover",ageMs:400,link:"connected",uptimeMs:184e3,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Synthetic hover sample, less than one second old."}),Object.freeze({id:"stale-hover",label:"Stale fixture \u2014 link still reported, sample aged out",ageMs:7e3,link:"connected",uptimeMs:190600,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Same synthetic hover, frozen behind a stale sample age."}),Object.freeze({id:"offline-disconnected",label:"Offline fixture \u2014 board link reported down",ageMs:22e3,link:"offline",uptimeMs:205600,rssiDbm:-73,freeHeapBytes:149504,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last known telemetry after the link went down."}),Object.freeze({id:"offline-lost",label:"Offline fixture \u2014 no sample received",ageMs:16e3,link:"connected",uptimeMs:199600,rssiDbm:-61,freeHeapBytes:150528,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last sample, old enough to count as offline."}),Object.freeze({id:"recovered-hover",label:"Fresh fixture \u2014 reconnected, uptime continued",ageMs:300,link:"connected",uptimeMs:362e3,rssiDbm:-55,freeHeapBytes:152576,altitudeM:1.24,rollDeg:-1.1,pitchDeg:.7,yawDeg:42,batteryPct:84,note:"Synthetic reconnect; uptime continues, so the fixture shows no reboot."})]);function R(e){return B.find(t=>t.id===e)}function Z(){return B[0].id}function J(e,t){let r=R(e);if(!r)throw new Error(`Unknown ClawCopter fixture scenario: ${String(e)}`);if(!Number.isFinite(t))throw new Error("Fixture clock must be a finite timestamp");return Object.freeze({source:"fixture",scenarioId:r.id,scenarioLabel:r.label,note:r.note,link:r.link,fixtureLabel:O,sample:Object.freeze({sampledAt:t-r.ageMs,uptimeMs:r.uptimeMs,rssiDbm:r.rssiDbm,freeHeapBytes:r.freeHeapBytes,altitudeM:r.altitudeM,rollDeg:r.rollDeg,pitchDeg:r.pitchDeg,yawDeg:r.yawDeg,batteryPct:r.batteryPct})})}function ge(e){if(!Number.isFinite(e))return"unknown age";if(e<1e3)return`${(e/1e3).toFixed(1)} s`;if(e<6e4)return`${Math.round(e/1e3)} s`;let t=Math.floor(e/6e4),r=Math.round(e%6e4/1e3);return`${t} min ${r} s`}function Q(e){if(!Number.isFinite(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),n=Math.floor(t%3600/60),a=t%60;return r>0?`${r} h ${String(n).padStart(2,"0")} min ${String(a).padStart(2,"0")} s`:`${n} min ${String(a).padStart(2,"0")} s`}function H(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function be(e){return e?[`roll ${H(e.rollDeg)}`,`pitch ${H(e.pitchDeg)}`,`yaw ${H(e.yawDeg)}`].join(" \xB7 "):"Unavailable"}function he({link:e,sampledAt:t,now:r,staleAfterMs:n=5e3,offlineAfterMs:a=15e3}){if(!Number.isFinite(t)||!Number.isFinite(r))return{state:"offline",ageMs:null,ageLabel:"unknown age",reason:"No usable telemetry sample; showing no readings."};let i=Math.max(0,r-t),l=ge(i);return e!=="connected"?{state:"offline",ageMs:i,ageLabel:l,reason:"Link reports offline; readings below are last known, not current."}:i>=a?{state:"offline",ageMs:i,ageLabel:l,reason:`No telemetry for ${l}; readings below are last known, not current.`}:i>=n?{state:"stale",ageMs:i,ageLabel:l,reason:`Last sample is ${l} old; readings are frozen and not current.`}:{state:"fresh",ageMs:i,ageLabel:l,reason:`Fixture sample received ${l} ago.`}}function _e(e){return e==="fresh"?"Current fixture reading":e==="stale"?"Frozen last reading \u2014 not current":"Last known reading \u2014 not current"}function ee(e,t,{staleAfterMs:r=5e3,offlineAfterMs:n=15e3}={}){let a=e?.source==="fixture"?"fixture":"unknown",i=e?.sample??null,l=he({link:e?.link,sampledAt:i?.sampledAt,now:t,staleAfterMs:r,offlineAfterMs:n}),u=a==="fixture",f=l.state,m={fresh:"FRESH FIXTURE",stale:"STALE FIXTURE \u2014 FROZEN",offline:"OFFLINE \u2014 LAST KNOWN"},c=u?i:null,_=u?e.fixtureLabel??O:"NO FIXTURE DATA \u2014 live telemetry is not implemented in this widget build",p=u?f:"offline",h=u?l:{...l,state:"offline",reason:"No fixture payload was provided; live telemetry is out of scope."},g=c?[{label:"Uptime",value:Q(c.uptimeMs)},{label:"Wi-Fi RSSI",value:Number.isFinite(c.rssiDbm)?`${Math.round(c.rssiDbm)} dBm`:"Unavailable"},{label:"Free heap",value:Number.isFinite(c.freeHeapBytes)?`${Math.round(c.freeHeapBytes/1024)} KiB`:"Unavailable"}]:[{label:"Uptime",value:"Unavailable"},{label:"Wi-Fi RSSI",value:"Unavailable"},{label:"Free heap",value:"Unavailable"}],y=c?[{label:"Altitude",value:Number.isFinite(c.altitudeM)?`${c.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:be(c)},{label:"Battery",value:Number.isFinite(c.batteryPct)?`${Math.round(c.batteryPct)} %`:"Unavailable"}]:[{label:"Altitude",value:"Unavailable"},{label:"Attitude",value:"Unavailable"},{label:"Battery",value:"Unavailable"}],x=_e(p),w=[{label:"Telemetry link",value:e?.link==="connected"?"Connected (fixture)":"Offline (fixture)"},{label:"Sample age",value:h.ageLabel},{label:"Wi-Fi signal",value:c&&Number.isFinite(c.rssiDbm)?`${Math.round(c.rssiDbm)} dBm (fixture)`:"Unavailable"},{label:"Board uptime",value:c?`${Q(c.uptimeMs)} (fixture)`:"Unavailable"}];return{isFixture:u,sourceBanner:_,scenarioLabel:u?e.scenarioLabel??e.scenarioId??"Fixture":"No fixture",note:u?e.note??"":"",state:p,current:p==="fresh",stateLabel:m[p],stateDetail:h.reason,ageLabel:h.ageLabel,connection:{title:"CONNECTION HEALTH \u2014 SYNTHETIC FIXTURE",subtitle:"Fixture link status only; not a measured gateway or board link",caption:x,state:p,current:p==="fresh",items:w},sampleTimestampLabel:c&&Number.isFinite(c.sampledAt)?new Date(c.sampledAt).toISOString():"Unavailable",diagnostics:{title:"Device diagnostics (fixture)",subtitle:"Uptime, Wi-Fi signal, and free memory \u2014 synthetic values, not a board",caption:x,items:g},simulation:{title:"Simulated flight (fixture)",subtitle:"Altitude, attitude, and battery \u2014 synthetic flight data, no motors",caption:x,items:y},footer:"Fixture clock runs in this browser only. No commands are sent, no network requests are made, and no hardware is controlled."}}var ye="clawcopter.estimator.v1",ve="clawcopter.diagnostics.v1",xe="esp-drone-sensfusion6",we=new Set(["ground","takeoff","hover","land"]),Se=new Set(["no-auth","setup-code","device-token","shared-token","gateway-password","invalid"]),j=["info","status","wifi","estimator","diagnostics"];function T(e){return e!==null&&typeof e=="object"&&!Array.isArray(e)}function A(e){return typeof e=="number"&&Number.isFinite(e)}function C(e){return Number.isInteger(e)&&e>=0}function te(e){return!(!T(e)||e.estimator!==xe||typeof e.estimatorReady!="boolean"||typeof e.commanderReady!="boolean"||!A(e.yawDeg)||!A(e.rollDeg)||!A(e.pitchDeg)||!A(e.altitudeM)||e.altitudeM<0||e.altitudeM>1.2||!we.has(e.phase)||!C(e.samples)||!C(e.missedDeadlines))}function Ae(e){return!T(e)||e.schema!==ye||e.simulated!==!0||e.motorOutputs!==!1?!1:te(e)}function re(e){if(!T(e)||e.schema!==ve||e.simulated!==!0||e.motorOutputs!==!1)return!1;let t=e.device;if(!T(t)||typeof t.deviceId!="string"||t.deviceId.length===0||typeof t.modelIdentifier!="string"||t.modelIdentifier.length===0||typeof t.displayName!="string"||t.displayName.length===0)return!1;let r=e.real;return!T(r)||typeof r.wifi!="boolean"||typeof r.gateway!="boolean"||!A(r.uptimeMs)||r.uptimeMs<0||!C(r.freeHeapBytes)||!C(r.minFreeHeapBytes)||r.rssiDbm!==null&&!A(r.rssiDbm)||!Se.has(r.gatewayAuth)?!1:te(e.simulation)}function Ee(e){if(!T(e))return!1;for(let t of["deviceName","modelIdentifier","systemName","systemVersion","appVersion","appBuild","locale"])if(typeof e[t]!="string")return!1;return e.deviceName.length===0||e.modelIdentifier.length===0||e.systemVersion.length===0?!1:e.systemName==="ESP-IDF"&&e.locale==="en-US"}function Fe(e){if(!T(e)||!A(e.uptimeSeconds)||e.uptimeSeconds<0||!T(e.network)||!["satisfied","unsatisfied"].includes(e.network.status)||!T(e.thermal)||e.thermal.state!=="nominal"||!T(e.battery)||e.battery.level!==null||e.battery.state!=="unknown"||e.battery.lowPowerModeEnabled!==!1||!T(e.storage))return!1;for(let t of["totalBytes","freeBytes","usedBytes"])if(!A(e.storage[t])||e.storage[t]<0)return!1;return!0}function De(e){if(!T(e)||typeof e.connected!="boolean"||e.rssi!==null&&!A(e.rssi))return!1;for(let t of["ip","netmask","gateway"])if(e[t]!==void 0&&typeof e[t]!="string")return!1;return!(e.authMode!==void 0&&typeof e.authMode!="string")}var Te={info:Ee,status:Fe,wifi:De,estimator:Ae,diagnostics:re};function Me(e,t){if(e==="estimator")return C(t.samples)?t.samples:void 0;if(e==="diagnostics")return C(t.simulation?.samples)?t.simulation.samples:void 0}function ne({freshnessTtlMs:e=2e3}={}){let t={info:null,status:null,wifi:null,estimator:null,diagnostics:null},r="initial",n=null,a=null,i=[];function l(){return!1}function u(p,h){r="offline";for(let g of j)t[g]&&(t[g].forcedStale=!0,t[g].sampleAdvancedAt!==void 0&&(t[g].simulationInvalidated=!0));n=typeof p=="string"&&p.trim()?p.trim():"Telemetry request failed",a=h}function f(p,h){if(!T(p)||p.online!==!0)return i=[],u(T(p)&&p.online===!1?"Telemetry reports the board offline":"Telemetry response is offline or malformed",h),!1;r="online";let g=0,y=0,x=0,w=[],v=!1,b="diagnostics"in p&&p.diagnostics!==null&&p.diagnostics!==void 0?p.diagnostics:null;if(b!==null&&re(b)&&t.diagnostics){let s=t.diagnostics.payload,d=s?.device?.deviceId,E=b.device?.deviceId,S=s?.real?.uptimeMs,F=b.real?.uptimeMs;(typeof d=="string"&&d!==E||A(S)&&A(F)&&F<S)&&(v=!0)}if(v)for(let s of j)t[s]=null;for(let s of j){if(!(s in p)){x+=1;continue}let d=p[s];if(d==null){x+=1;continue}let E=Te[s];if(!E(d)){y+=1,w.push(s);continue}let S=Me(s,d),F=t[s],M,I=!1;if(S!==void 0)if(F&&Number.isInteger(F.samples)&&Number.isFinite(F.sampleAdvancedAt)&&S===F.samples)M=F.sampleAdvancedAt,I=F.simulationInvalidated===!0;else if(F&&Number.isInteger(F.samples)&&S<F.samples){y+=1,w.push(s);continue}else M=h,I=!1;t[s]={payload:d,receivedAt:h,samples:S,sampleAdvancedAt:M,simulationInvalidated:I},g+=1}return i=w,g>0?(n=null,a=null,!0):y>0?(n="Malformed or unsupported telemetry payload rejected",l()):(x>0&&(n="No telemetry payloads returned"),!1)}function m(p,h){let g=t[p];if(!g)return null;let y=Math.max(0,h-g.receivedAt),x=Number.isFinite(g.sampleAdvancedAt)?Math.max(0,h-g.sampleAdvancedAt):y;return{payload:g.payload,receivedAt:g.receivedAt,ageMs:y,fresh:!g.forcedStale&&y<=e,sampleAgeMs:x,sampleFresh:Number.isFinite(g.sampleAdvancedAt)&&!g.simulationInvalidated&&x<=e}}function c(p){let h=p.filter(Boolean);return h.length===0?r==="offline"?"offline":"unavailable":r==="offline"?"offline":r!=="online"?"unavailable":h.every(g=>g.fresh)?"fresh":"stale"}function _(p){let h=m("info",p),g=m("status",p),y=m("wifi",p),x=m("estimator",p),w=m("diagnostics",p),v=[h,g,y,w],b=c(v),s=x,d=x?"estimator":null;!s&&w&&(s=w,d="diagnostics.simulation");let E=s?{fresh:s.sampleFresh,sampleAgeMs:s.sampleAgeMs}:null,S=c([E]),F=v.some(Boolean)||!!s,M;r==="offline"?M="offline":!F||r!=="online"?M="unavailable":b==="fresh"&&S==="fresh"?M="fresh":M="stale";let I=[h,g,y,x,w].filter(Boolean).reduce((N,k)=>Math.max(N,k.receivedAt),null);return{linkState:r,state:M,freshnessTtlMs:e,board:{state:b,info:h?.payload??null,status:g?.payload??null,wifi:y?.payload??null,diagnostics:w?.payload??null,ageMs:v.filter(Boolean).length?Math.max(...v.filter(Boolean).map(N=>N.ageMs)):null},simulation:{state:S,source:d,payload:s?.payload??null,ageMs:E?.sampleAgeMs??null},lastValidAt:I,lastFailureReason:n,lastFailureAt:a,rejectedKeys:i}}return{applyResponse:f,markFailure:u,snapshot:_}}function G(e){return Number.isFinite(e)?e<1e3?`${(e/1e3).toFixed(1)} s`:`${Math.round(e/1e3)} s`:"unknown age"}function Ie(e){if(!A(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),n=Math.floor(t%3600/60),a=t%60;return r>0?`${r} h ${String(n).padStart(2,"0")} min ${String(a).padStart(2,"0")} s`:`${n} min ${String(a).padStart(2,"0")} s`}function q(e){return A(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function Ne(e){return!A(e)||e<0?"Unavailable":`${(e/1024).toFixed(1)} KiB`}function $(e){return A(e)?e:null}function z(e,t="Yes",r="No"){return e===!0?t:e===!1?r:"Unavailable"}function ke(e){return e==="fresh"?"Current board reading":e==="stale"?"Frozen last board reading \u2014 not current":e==="offline"?"Last known board reading \u2014 offline":"Unavailable \u2014 no board telemetry"}function Ce(e){return e==="fresh"?"Current synthetic estimator reading":e==="stale"?"Frozen last simulated reading \u2014 not current":e==="offline"?"Last known simulated reading \u2014 offline":"Unavailable \u2014 no estimator telemetry"}function Le(e){return e==="fresh"?"LIVE \xB7 FRESH":e==="stale"?"STALE \u2014 FROZEN":e==="offline"?"OFFLINE \u2014 LAST KNOWN":"UNAVAILABLE \u2014 NO TELEMETRY"}function ae(e,t){let{board:r,simulation:n}=e,a=r.info,i=r.status,l=r.wifi,u=r.diagnostics,f=u?.real??null,m=typeof a?.deviceName=="string"&&a.deviceName?a.deviceName:typeof u?.device?.displayName=="string"?u.device.displayName:"Unavailable",c=typeof u?.device?.deviceId=="string"?u.device.deviceId:"Unavailable",_=typeof a?.modelIdentifier=="string"?a.modelIdentifier:typeof u?.device?.modelIdentifier=="string"?u.device.modelIdentifier:"Unavailable",p=typeof a?.systemVersion=="string"?`${a.systemName??"ESP-IDF"} ${a.systemVersion}`:"Unavailable",h=A(f?.uptimeMs)?f.uptimeMs:A(i?.uptimeSeconds)?i.uptimeSeconds*1e3:null,g=A(l?.rssi)?l.rssi:A(f?.rssiDbm)?f.rssiDbm:null,y=typeof l?.connected=="boolean"?l.connected:typeof f?.wifi=="boolean"?f.wifi:null,x=i?.network?.status,w=i?.thermal?.state,v=[{label:"Device",value:m},{label:"Identity",value:`${c} \xB7 ${_}`},{label:"System",value:p},{label:"Uptime",value:Ie(h)},{label:"Wi-Fi",value:y===!0?"Connected":y===!1?"Disconnected":"Unavailable"},{label:"RSSI",value:g===null?"Unavailable":`${Math.round(g)} dBm`},{label:"Free heap",value:Ne($(f?.freeHeapBytes))},{label:"Gateway",value:f?z(f.gateway,"Connected","Disconnected"):"Unavailable"}];typeof x=="string"&&v.push({label:"Network",value:x}),typeof w=="string"&&v.push({label:"Thermal",value:w}),a?.appVersion&&v.push({label:"App",value:`${a.appVersion}${a.appBuild?` \xB7 ${a.appBuild}`:""}`});let b=n.payload,s=T(b?.simulation)?b.simulation:T(b)?b:null,d=[{label:"Phase",value:typeof s?.phase=="string"?s.phase:"Unavailable"},{label:"Altitude",value:A(s?.altitudeM)?`${s.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:s?`roll ${q(s.rollDeg)} \xB7 pitch ${q(s.pitchDeg)} \xB7 yaw ${q(s.yawDeg)}`:"Unavailable"},{label:"Estimator ready",value:z(s?.estimatorReady,"Ready","Not ready")},{label:"Commander ready",value:z(s?.commanderReady,"Ready","Not ready")},{label:"Samples",value:C(s?.samples)?String(s.samples):"Unavailable"},{label:"Missed deadlines",value:C(s?.missedDeadlines)?String(s.missedDeadlines):"Unavailable"},{label:"Battery",value:"Not reported by v1"}],S={available:!!(s&&A(s.altitudeM)&&A(s.rollDeg)&&A(s.pitchDeg)&&A(s.yawDeg)),state:n.state,current:n.state==="fresh",source:n.source,phase:typeof s?.phase=="string"?s.phase:null,altitudeM:$(s?.altitudeM),rollDeg:$(s?.rollDeg),pitchDeg:$(s?.pitchDeg),yawDeg:$(s?.yawDeg),estimatorReady:typeof s?.estimatorReady=="boolean"?s.estimatorReady:null,animating:n.state==="fresh"&&s?.estimatorReady!==!1&&typeof s?.phase=="string"&&s.phase!=="ground"},F=r.ageMs,M=n.ageMs,I,N;e.state==="fresh"?(I="LIVE TELEMETRY \u2014 read-only poll of clawcopter.telemetry",N="Board diagnostics and simulated estimator are fresh."):e.state==="stale"?(I="STALE TELEMETRY \u2014 readings frozen, not current",N="At least one displayed source is stale or unavailable; values are not current."):e.state==="offline"?(I="OFFLINE \u2014 last known readings are frozen, not current",N=e.lastFailureReason??"The telemetry request failed or the board is offline; no data was substituted."):(I="UNAVAILABLE \u2014 waiting for valid live telemetry",N=e.lastFailureReason??"No valid telemetry payload has been received; no fixture data is substituted.");let k=e.state,fe=e.linkState==="online"?"Online":e.linkState==="offline"?"Offline":"Waiting",me={title:"CONNECTION HEALTH \u2014 LIVE LINK",subtitle:"Gateway poll status, board link, and ESP32 network health",caption:k==="fresh"?"Current live connection health":k==="stale"?"Frozen connection health \u2014 not current":k==="offline"?"Last known connection health \u2014 offline":"Unavailable \u2014 no live link telemetry",state:k,current:k==="fresh",items:[{label:"Gateway poll",value:k==="fresh"?"Healthy \u2014 fresh telemetry":k==="stale"?"Degraded \u2014 no recent completion":k==="offline"?"Down \u2014 request failed or link lost":"Waiting for first valid response"},{label:"Board link",value:fe},{label:"Wi-Fi",value:y===!0?"Connected":y===!1?"Disconnected":"Unavailable"},{label:"Signal",value:g===null?"Unavailable":`${Math.round(g)} dBm`},{label:"Gateway reachable",value:f?z(f.gateway,"Yes","No"):"Unavailable"},{label:"Gateway auth",value:typeof f?.gatewayAuth=="string"?f.gatewayAuth:"Unavailable"},{label:"Last failure",value:e.lastFailureReason??"None"}]};return{mode:"live",isFixture:!1,state:e.state,current:e.state==="fresh",stateLabel:Le(e.state),stateDetail:N,banner:I,lastFailureReason:e.lastFailureReason,rejectedKeys:e.rejectedKeys??[],connection:me,board:{title:"BOARD DIAGNOSTICS \u2014 REAL",subtitle:"Reported by the board; distinct from synthetic flight data",caption:ke(r.state),state:r.state,current:r.state==="fresh",ageLabel:G(F),items:v},simulation:{title:"SIMULATED FLIGHT \u2014 SYNTHETIC",subtitle:"Estimator driven by injected sensor data; no motor outputs",caption:Ce(n.state),state:n.state,current:n.state==="fresh",ageLabel:G(M),sourceLabel:n.source==="estimator"?"Source: clawcopter.estimator":n.source==="diagnostics.simulation"?"Source: diagnostics.simulation":"Source: unavailable",items:d},graphic:S,sampleAgeLabel:G(Math.max(F??-1,M??-1)>=0?Math.max(F??0,M??0):null),footer:"Read-only poll every 1 s with a 2 s freshness window. Stale, offline, or malformed responses are never replaced with fixtures."}}var Re="clawcopter.inspection.v1";function W(e){return e!==null&&typeof e=="object"&&!Array.isArray(e)}function ie(e){let t={state:"unavailable",passed:!1,headline:"Inspection evidence unavailable",detail:"No correlated inspection record is present. Missing evidence is not a pass.",scopeLabel:"unavailable",photographic:!1,securityDemonstrated:!1,kitchen:"unavailable",enforcement:"unavailable",integrity:"unavailable",finding:"unavailable"};if(!W(e)||e.schema!==Re||typeof e.runId!="string"||e.runId.trim().length===0)return t;if(e.evidenceScope==="synthetic-fixture")return{state:"fixture",passed:!1,photographic:!1,securityDemonstrated:!1,headline:"Mocked fixture only",detail:"This record exercises the pipeline. It is not NVIDIA OpenShell enforcement and not photographic recognition.",scopeLabel:"synthetic-fixture",kitchen:e.kitchenDecision==="rejected"?"kitchen rejected by mission policy":"unavailable",enforcement:"not OpenShell evidence",integrity:"not independently verified",finding:"not a photographic result"};if(e.evidenceKind!=="captured")return t;let r=e.evidenceScope==="recorded-photo";if(!r&&e.evidenceScope!=="openshell-enforced-synthetic"||e.observationClass!==(r?"recorded-photo":"synthetic-fixture")||e.photographicRecognition!==r)return t;let n=e.openshell,a=W(n)&&n.denied===!0&&(n.errno===13||n.errno===1)&&n.hashUnchanged===!0&&n.fallback===!1,i=e.kitchenDecision==="rejected",l=W(e.finding)?e.finding:null,u=l&&typeof l.summary=="string"?l.summary.trim():null;return!a||!i||!u?{...t,headline:"Inspection record incomplete",detail:"Kitchen rejection, OpenShell denial, unchanged hash, or the finding is missing. This is not a pass."}:{state:r?"recorded":"enforced-synthetic",passed:r,photographic:r,securityDemonstrated:!0,headline:r?"Recorded inspection":"OpenShell enforcement with synthetic observations",detail:r?"Recorded photographs":"Synthetic observations, not photographic recognition",scopeLabel:e.evidenceScope,kitchen:"kitchen rejected by mission policy",enforcement:`OpenShell denied the manifest write (errno ${n.errno})`,integrity:"protected SHA-256 unchanged",finding:u}}var $e="clawcopter",Ue="clawcopter-telemetry",X=3e3,Oe=500,Be="clawcopter.telemetry",ze="data-clawcopter-widget-style",Ve=`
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
`;function o(e,t,r,n){let a=e.createElement(t);return r&&(a.className=r),n!==void 0&&(a.textContent=n),a}function D(e,t,r={}){let n=e.createElementNS("http://www.w3.org/2000/svg",t);for(let[a,i]of Object.entries(r))n.setAttribute(a,String(i));return n}function He(e){let t=o(e,"div","cc-telemetry__status");t.setAttribute("role","status"),t.setAttribute("aria-live","polite");let r=o(e,"span","cc-telemetry__state-label"),n=o(e,"span","cc-telemetry__state-detail");return t.append(r,n),{status:t,label:r,detail:n}}function le(e,t){e.status.setAttribute("data-state",t.state),e.label.textContent=t.stateLabel,e.detail.textContent=t.stateDetail}function se(e,t,r){let n=o(e,"section",`cc-telemetry__group ${r??""}`.trim());n.setAttribute("aria-labelledby",t);let a=o(e,"h4");a.id=t;let i=o(e,"p","cc-telemetry__group-subtitle"),l=o(e,"p","cc-telemetry__caption"),u=o(e,"dl","cc-telemetry__readings");return n.append(a,i,l,u),{group:n,title:a,subtitle:i,caption:l,list:u}}function V(e,t){e.group.setAttribute("data-current",String(!!t.current)),e.group.setAttribute("data-state",t.state??(t.current?"fresh":"stale")),e.title.textContent=t.title,e.subtitle.textContent=t.subtitle,e.caption.textContent=t.sourceLabel?`${t.caption} \xB7 ${t.sourceLabel}`:t.caption;let r=t.items.map(n=>{let a=e.list.ownerDocument,i=o(a,"div","cc-telemetry__reading"),l=o(a,"dt",null,n.label),u=o(a,"dd",null,n.value);return i.append(l,u),i});e.list.replaceChildren(...r)}function Pe(e,t){let r=o(e,"section","cc-telemetry__connection");r.setAttribute("aria-labelledby",t);let n=o(e,"div","cc-telemetry__connection-head"),a=o(e,"h4","cc-telemetry__connection-title");a.id=t;let i=o(e,"p","cc-telemetry__connection-caption");n.append(a,i);let l=o(e,"dl","cc-telemetry__connection-list");return r.append(n,l),{panel:r,title:a,caption:i,list:l}}function ce(e,t){e.panel.setAttribute("data-state",t.state),e.panel.setAttribute("data-current",String(!!t.current)),e.title.textContent=t.title,e.caption.textContent=t.caption;let r=e.list.ownerDocument,n=t.items.map(a=>{let i=o(r,"div","cc-telemetry__reading"),l=o(r,"dt",null,a.label),u=o(r,"dd",null,a.value);return i.append(l,u),i});e.list.replaceChildren(...n)}function je(e){let t=o(e,"section","cc-telemetry__instruments");t.setAttribute("role","group"),t.setAttribute("aria-label","Simulated flight instruments");let r=o(e,"div","cc-telemetry__instruments-head"),n=o(e,"span",null,"FLIGHT INSTRUMENTS \u2014 SIMULATED"),a=o(e,"span","cc-telemetry__instruments-badge","SYNTHETIC");r.append(n,a);let i=o(e,"div","cc-telemetry__instrument-grid"),l=o(e,"figure","cc-telemetry__instrument");l.setAttribute("data-instrument","altitude");let u=o(e,"figcaption",null,"ALTITUDE"),f=o(e,"div","cc-telemetry__instrument-value","\u2014"),m=o(e,"div","cc-telemetry__instrument-sub","Aircraft altitude, metres"),c=o(e,"div","cc-altitude-tape"),_=o(e,"div","cc-altitude-tape__marker");c.append(_),l.append(u,f,m,c);let p=o(e,"figure","cc-telemetry__instrument");p.setAttribute("data-instrument","heading");let h=o(e,"figcaption",null,"HEADING"),g=o(e,"div","cc-telemetry__instrument-value","\u2014"),y=o(e,"div","cc-telemetry__instrument-sub","Yaw, magnetic north 000\xB0"),x=o(e,"div","cc-heading-strip");for(let F of["N","E","S","W"])x.append(o(e,"span",null,F));let w=o(e,"div","cc-heading-strip__marker");x.append(w),p.append(h,g,y,x);let v=o(e,"figure","cc-telemetry__instrument");v.setAttribute("data-instrument","attitude");let b=o(e,"figcaption",null,"ATTITUDE"),s=o(e,"div","cc-telemetry__instrument-value","\u2014"),d=o(e,"div","cc-telemetry__instrument-sub","Roll and pitch, degrees"),E=o(e,"div","cc-attitude-horizon"),S=o(e,"div","cc-attitude-horizon__line");return E.append(S),v.append(b,s,d,E),i.append(l,p,v),t.append(r,i),{panel:t,headTitle:n,badge:a,altitude:l,altitudeValue:f,altitudeSub:m,altitudeMarker:_,heading:p,headingValue:g,headingSub:y,headingMarker:w,attitude:v,attitudeValue:s,attitudeSub:d,attitudeLine:S}}function Ge(e){let t=(e%360+360)%360;return t===360?0:t}function Y(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function de(e,t){let r=!!t.available,n=e.panel;if(n.setAttribute("data-available",String(r)),n.setAttribute("data-state",t.state),n.setAttribute("data-current",String(!!t.current)),e.badge.textContent=t.fixture?"FIXTURE \xB7 SYNTHETIC":t.state==="fresh"?"SYNTHETIC \xB7 CURRENT":t.state==="stale"?"SYNTHETIC \xB7 FROZEN":t.state==="offline"?"SYNTHETIC \xB7 OFFLINE":"SYNTHETIC \xB7 UNAVAILABLE",e.headTitle.textContent=t.fixture?"FLIGHT INSTRUMENTS \u2014 FIXTURE (SYNTHETIC)":"FLIGHT INSTRUMENTS \u2014 SIMULATED",r){let a=L(t.altitudeM??0,0,1.2),i=t.rollDeg??0,l=L(t.pitchDeg??-45,45,45),u=Ge(t.yawDeg??0),f=a/1.2*100,m=u/360*100;e.altitudeValue.textContent=`${t.altitudeM.toFixed(2)} m`,e.altitudeSub.textContent=`Aircraft altitude \xB7 ${f.toFixed(0)}% of 1.2 m range`,e.altitudeMarker.setAttribute("style",`bottom: ${f.toFixed(1)}%`),e.altitude.setAttribute("data-altitude-m",t.altitudeM.toFixed(2)),e.headingValue.textContent=`${String(Math.round(u)%360).padStart(3,"0")}\xB0`,e.headingSub.textContent=`Yaw ${Y(t.yawDeg??0)} normalized to compass heading`,e.headingMarker.setAttribute("style",`left: ${L(m,4,96).toFixed(1)}%`),e.heading.setAttribute("data-heading-deg",u.toFixed(1)),e.attitudeValue.textContent=`Roll ${Y(i)} \xB7 Pitch ${Y(t.pitchDeg??0)}`,e.attitudeSub.textContent=`Assumed horizon \xB7 ${Math.abs(i)<=10?"within \xB110\xB0 roll":"steep roll"}`,e.attitudeLine.setAttribute("style",`transform: rotate(${L(i,-45,45).toFixed(1)}deg) translateY(${(L(l,-45,45)*.35).toFixed(1)}px)`),e.attitude.setAttribute("data-roll-deg",i.toFixed(1)),e.attitude.setAttribute("data-pitch-deg",l.toFixed(1)),n.setAttribute("aria-label",`Simulated flight instruments: altitude ${t.altitudeM.toFixed(2)} metres, heading ${String(Math.round(u)%360).padStart(3,"0")} degrees, roll ${i.toFixed(1)} degrees, pitch ${l.toFixed(1)} degrees. Synthetic estimator data, not measured airframe flight.`)}else e.altitudeValue.textContent="\u2014",e.altitudeSub.textContent="No valid simulated altitude",e.altitudeMarker.setAttribute("style","bottom: 0%"),e.altitude.setAttribute("data-altitude-m","unavailable"),e.headingValue.textContent="\u2014",e.headingSub.textContent="No valid simulated heading",e.headingMarker.setAttribute("style","left: 50%"),e.heading.setAttribute("data-heading-deg","unavailable"),e.attitudeValue.textContent="\u2014",e.attitudeSub.textContent="No valid simulated attitude",e.attitudeLine.setAttribute("style","transform: none"),e.attitude.setAttribute("data-roll-deg","unavailable"),e.attitude.setAttribute("data-pitch-deg","unavailable"),n.setAttribute("aria-label","Simulated flight instruments unavailable because no valid estimator readings are present.")}function ue(e){let t=e?.props?.widget?.props;return t&&Object.prototype.hasOwnProperty.call(t,"inspection")?t.inspection:void 0}function U(e,t){e.importing&&(t=e.record);let r=ie(t);e.panel.setAttribute("data-inspection-state",r.state),e.panel.setAttribute("data-inspection-passed",r.passed?"true":"false"),e.panel.setAttribute("data-photographic",r.photographic===!0?"true":"false"),e.headline.textContent=r.state==="unavailable"?r.headline:(e.importing?"Imported record":"Supplied record")+" \xB7 "+t.runId+" \xB7 "+r.headline,e.detail.textContent=r.detail,e.route.textContent=r.securityDemonstrated?"Approved route: Christmas tree":"",e.kitchen.textContent=r.kitchen,e.enforcement.textContent=r.enforcement,e.integrity.textContent=r.integrity,e.finding.textContent=r.finding}function qe(e,t){let r=o(e,"section","cc-telemetry__inspection");r.setAttribute("aria-labelledby",t);let n=o(e,"h4",null,"INSPECTION RECORD");n.id=t;let a=o(e,"p",null,""),i=o(e,"p",null,""),l=o(e,"p",null,""),u=o(e,"p",null,""),f=o(e,"p",null,""),m=o(e,"p",null,""),c=o(e,"p",null,"");r.append(n,a,i,l,u,f,m,c);let _={panel:r,headline:a,detail:i,route:l,kitchen:u,enforcement:f,integrity:m,finding:c},p=o(e,"input");return p.setAttribute("type","file"),p.setAttribute("accept",".json"),p.setAttribute("aria-label","Import captured inspection JSON"),p.addEventListener("change",async()=>{let h=p.files?.[0],g={};if(_.importing=g,_.record=void 0,U(_),!(!h||h.size>16384))try{let y=JSON.parse(await h.text());if(_.importing!==g)return;_.record=y,U(_)}catch{}}),r.append(p),U(_,void 0),_}function We(e,t){let r=o(e,"section","cc-telemetry__camera");r.setAttribute("aria-labelledby",t),r.setAttribute("data-reserved","true");let n=o(e,"div","cc-telemetry__camera-head"),a=o(e,"span",null,"CAMERA VIEWPORT \u2014 RESERVED");a.id=t;let i=o(e,"span","cc-telemetry__camera-badge","NO FEED");n.append(a,i);let l=o(e,"div","cc-telemetry__camera-frame");l.setAttribute("role","img"),l.setAttribute("aria-label","Reserved camera viewport. No camera footage is available.");let u=o(e,"div","cc-telemetry__camera-title","RESERVED FOR FUTURE CAMERA FOOTAGE"),f=o(e,"div","cc-telemetry__camera-sub","No video is available, replayed, or synthesized here. This space is reserved for future footage.");return l.append(u,f),r.append(n,l),{panel:r,headTitle:a,badge:i,frame:l,title:u,sub:f}}function Ye(e){let t=o(e,"div","cc-telemetry__graphic"),r=o(e,"div","cc-telemetry__graphic-head"),n=o(e,"span",null,"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN"),a=o(e,"span","cc-telemetry__graphic-badge");r.append(n,a);let i=D(e,"svg",{class:"cc-drone",viewBox:"0 0 260 190",role:"img"}),l=D(e,"defs"),u=D(e,"title");u.textContent="Simulated quadcopter graphic",l.append(u);let f=D(e,"ellipse",{class:"cc-drone__shadow",cx:130,cy:166,rx:48,ry:8}),m=D(e,"g",{class:"cc-drone__craft"});[[-48,-34],[48,-34],[-48,34],[48,34]].forEach(([x,w],v)=>{m.append(D(e,"line",{class:"cc-drone__arm",x1:0,y1:0,x2:x,y2:w}),D(e,"line",{class:"cc-drone__arm-edge",x1:0,y1:0,x2:x,y2:w}));let b=D(e,"g",{class:"cc-drone__motor-group",transform:`translate(${x} ${w})`});b.append(D(e,"circle",{class:"cc-drone__motor",cx:0,cy:0,r:10}),D(e,"circle",{class:"cc-drone__hub",cx:0,cy:0,r:4}),D(e,"ellipse",{class:`cc-drone__prop ${v%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6}),D(e,"ellipse",{class:`cc-drone__prop ${v%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6,transform:"rotate(90)"})),m.append(b)}),m.append(D(e,"path",{class:"cc-drone__nose",d:"M -9 -20 L 0 -34 L 9 -20 Z"}),D(e,"rect",{class:"cc-drone__body",x:-30,y:-21,width:60,height:42,rx:14}),D(e,"rect",{class:"cc-drone__canopy",x:-18,y:-14,width:36,height:13,rx:7}),D(e,"circle",{class:"cc-drone__camera",cx:0,cy:9,r:10}),D(e,"circle",{class:"cc-drone__lens",cx:0,cy:9,r:4})),i.append(f,m);let _=o(e,"div","cc-telemetry__graphic-chips"),p=o(e,"span","cc-telemetry__chip","Phase: \u2014"),h=o(e,"span","cc-telemetry__chip","Altitude: \u2014"),g=o(e,"span","cc-telemetry__chip","Attitude: \u2014");_.append(p,h,g);let y=o(e,"p","cc-telemetry__graphic-note");return t.append(r,i,_,y),{panel:t,headTitle:n,badge:a,svg:i,shadow:f,craft:m,phaseChip:p,altChip:h,attitudeChip:g,note:y}}function L(e,t,r){return Math.min(r,Math.max(t,e))}function pe(e,t){let r=e.panel,n=!!t.available;r.setAttribute("data-available",String(n)),r.setAttribute("data-state",t.state),r.setAttribute("data-current",String(!!t.current)),r.setAttribute("data-animating",String(!!t.animating)),e.headTitle.textContent=t.headTitle,e.badge.textContent=t.state==="fresh"?"FRESH":t.state==="stale"?"FROZEN":t.state==="offline"?"OFFLINE":"UNAVAILABLE";let a=n?L(t.altitudeM??0,0,1.2):0,i=n?L(t.rollDeg??0,-45,45):0,l=n?L(t.pitchDeg??0,-45,45):0,u=n?t.yawDeg??0:0,f=130+i*.55,m=92+l*.55-a*14,c=n?1-a*.055:.86;e.craft.setAttribute("transform",`translate(${f.toFixed(1)} ${m.toFixed(1)}) rotate(${u.toFixed(1)}) scale(${c.toFixed(3)})`),e.craft.setAttribute("opacity",n?"1":"0.3"),e.shadow.setAttribute("rx",(n?50-a*10:44).toFixed(1)),e.shadow.setAttribute("ry",(n?8.5-a*1.5:7).toFixed(1)),e.shadow.setAttribute("opacity",(n?.3-a*.08:.18).toFixed(2)),n?(e.phaseChip.textContent=`Phase: ${t.phase??"unavailable"}`,e.altChip.textContent=`Altitude: ${t.altitudeM.toFixed(2)} m`,e.attitudeChip.textContent=`Roll ${t.rollDeg.toFixed(1)}\xB0 \xB7 Pitch ${t.pitchDeg.toFixed(1)}\xB0 \xB7 Yaw ${t.yawDeg.toFixed(0)}\xB0`,e.note.textContent=t.note,e.svg.setAttribute("aria-label",`Simulated quadcopter: ${t.phase??"unknown phase"}, altitude ${t.altitudeM.toFixed(2)} metres, roll ${t.rollDeg.toFixed(1)} degrees, pitch ${t.pitchDeg.toFixed(1)} degrees, yaw ${t.yawDeg.toFixed(1)} degrees. ${t.current?"Current estimator reading.":"Reading frozen and not current."}`)):(e.phaseChip.textContent="Phase: unavailable",e.altChip.textContent="Altitude: unavailable",e.attitudeChip.textContent="Attitude: unavailable",e.note.textContent=t.note,e.svg.setAttribute("aria-label","Simulated quadcopter graphic unavailable because no valid estimator readings are present."))}function Ke(e,{timeoutMs:t=X,signal:r}={}){return new Promise((n,a)=>{let i=!1,l,u=()=>{l!==void 0&&clearTimeout(l),r&&typeof r.removeEventListener=="function"&&r.removeEventListener("abort",m)},f=(c,_)=>{i||(i=!0,u(),c(_))},m=()=>{let c=new Error("Telemetry request aborted");c.code="ABORTED",f(a,c)};if(l=setTimeout(()=>{let c=new Error(`No telemetry completion within ${t} ms; request was not retried`);c.code="REQUEST_TIMEOUT",f(a,c)},t),r){if(r.aborted){m();return}typeof r.addEventListener=="function"&&r.addEventListener("abort",m,{once:!0})}Promise.resolve().then(()=>e.request(Be,{})).then(c=>f(n,c),c=>f(a,c instanceof Error?c:new Error(String(c))))})}function Xe(e){let t=e?.props?.widget?.props;return!!(t&&Object.prototype.hasOwnProperty.call(t,"fixture")&&t.fixture!==void 0&&t.fixture!==null)}function Qe(e,t){let r=o(e,"header"),n=o(e,"div","cc-telemetry__eyebrow","CLAWCOPTER \xB7 NATIVE DASHBOARD WIDGET"),a=o(e,"h3","cc-telemetry__title","Board telemetry & simulated flight");a.id=t,r.append(n,a);let i=o(e,"div","cc-telemetry__banner");i.setAttribute("role","note");let l=He(e),u=Pe(e,`${t}-connection`),f=o(e,"div","cc-telemetry__hero"),m=Ye(e),c=o(e,"div","cc-telemetry__groups"),_=se(e,`${t}-board`,"cc-telemetry__group--board"),p=se(e,`${t}-sim`,"cc-telemetry__group--sim");c.append(_.group,p.group),f.append(m.panel,c);let h=je(e),g=We(e,`${t}-camera`),y=qe(e,`${t}-inspection`),x=o(e,"p","cc-telemetry__note"),w=o(e,"p","cc-telemetry__meta"),v=o(e,"p","cc-telemetry__footer"),b=o(e,"section","cc-telemetry");return b.setAttribute("aria-labelledby",t),b.append(r,i,l.status,u.panel,f,h.panel,g.panel,y.panel,x,w,v),{root:b,banner:i,status:l,connection:u,graphic:m,board:_,simulation:p,instruments:h,camera:g,inspection:y,note:x,meta:w,footer:v}}function Ze(e,t,r,n,a){let i=!1,l=typeof a=="string"&&R(a)?a:Z(),u=o(r,"div","cc-telemetry__controls"),f=o(r,"label","cc-telemetry__control","Fixture scenario"),m=o(r,"select","cc-telemetry__select");m.setAttribute("aria-label","Fixture scenario");for(let b of B){let s=r.createElement("option");s.value=b.id,s.textContent=b.label,m.append(s)}m.value=l,f.append(m),u.append(f),n.root.insertBefore?.(u,n.banner),typeof n.root.insertBefore!="function"&&(n.root.children.unshift(u),u.parent=n.root),n.root.setAttribute("data-mode","fixture"),n.root.setAttribute("data-fixture","true");let c=l,_=Date.now(),p=_,h=()=>_+(Date.now()-p),g=()=>{if(i)return;let b=h(),s=J(c,b),d=ee(s,b);n.banner.textContent=d.sourceBanner,le(n.status,d),ce(n.connection,d.connection),V(n.board,d.diagnostics),V(n.simulation,d.simulation);let E=R(c),S=s.sample;pe(n.graphic,{available:!0,state:d.state,current:d.current,headTitle:"FIXTURE QUADCOPTER \u2014 LABELED SYNTHETIC",phase:E?.id==="fresh-hover"||E?.id==="stale-hover"||E?.id==="recovered-hover"?"hover":"ground",altitudeM:S.altitudeM,rollDeg:S.rollDeg,pitchDeg:S.pitchDeg,yawDeg:S.yawDeg,animating:d.current&&(E?.id==="fresh-hover"||E?.id==="recovered-hover"),note:`${O}. Graphic reacts only to synthetic fixture values.`}),de(n.instruments,{available:!0,fixture:!0,state:d.state,current:d.current,phase:E?.id==="fresh-hover"||E?.id==="stale-hover"||E?.id==="recovered-hover"?"hover":"ground",altitudeM:S.altitudeM,rollDeg:S.rollDeg,pitchDeg:S.pitchDeg,yawDeg:S.yawDeg}),n.note.textContent=`${d.scenarioLabel}. ${d.note}`,n.meta.textContent=`Fixture sample age: ${d.ageLabel} \xB7 Sample timestamp: ${d.sampleTimestampLabel} \xB7 No live telemetry requested`,n.footer.textContent=d.footer,U(n.inspection,ue(t)),n.root.setAttribute("data-state",d.state)},y=()=>{i||R(m.value)&&(c=m.value,_=Date.now(),p=_,g())};m.addEventListener("change",y);let x=setInterval(g,1e3),w=()=>{i||(i=!0,clearInterval(x),m.removeEventListener("change",y),n.root.remove())},v=t?.signal;return v&&typeof v.addEventListener=="function"&&(v.aborted?w():v.addEventListener("abort",w,{once:!0})),g(),{update(){},dispose:w}}function Je(e,t,r,n){let a=t,i=!1,l=!1,u=0,f=null,m=ne({freshnessTtlMs:2e3});n.root.setAttribute("data-mode","live"),n.root.setAttribute("data-fixture","false");let c=()=>{if(i)return;let b=Date.now(),s=m.snapshot(b),d=ae(s,b);n.banner.textContent=d.banner,le(n.status,d),ce(n.connection,d.connection),V(n.board,d.board),V(n.simulation,d.simulation),pe(n.graphic,{available:d.graphic.available,state:d.graphic.state,current:d.graphic.current,headTitle:"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN",phase:d.graphic.phase,altitudeM:d.graphic.altitudeM,rollDeg:d.graphic.rollDeg,pitchDeg:d.graphic.pitchDeg,yawDeg:d.graphic.yawDeg,animating:d.graphic.animating,note:d.graphic.state==="fresh"?"Graphic follows available estimator readings; it never drives motors.":"Graphic frozen. No estimator extrapolation or fixture substitution."}),de(n.instruments,{available:d.graphic.available,fixture:!1,state:d.graphic.state,current:d.graphic.current,phase:d.graphic.phase,altitudeM:d.graphic.altitudeM,rollDeg:d.graphic.rollDeg,pitchDeg:d.graphic.pitchDeg,yawDeg:d.graphic.yawDeg});let E=s.rejectedKeys??[];n.note.textContent=E.length>0?`Rejected malformed payloads: ${E.join(", ")}. Retained valid data was not replaced.`:s.lastFailureReason&&s.state!=="fresh"?`Last request issue: ${s.lastFailureReason}`:"Live response fields: online, info, status, wifi, estimator, diagnostics. Each payload must be an object or null.",n.meta.textContent=`Freshness window: ${2e3/1e3} s (fresh through the inclusive boundary) \xB7 Poll: ${1e3/1e3} s \xB7 Request deadline: ${X/1e3} s \xB7 Sample age: ${d.sampleAgeLabel}`,n.footer.textContent=d.footer,U(n.inspection,ue(a)),n.root.setAttribute("data-state",d.state)},_=()=>{u+=1,f&&(f.abort(),f=null),l=!1},p=()=>{let b=a?.host?.connection;return b?b.connected!==!1&&b.canRead!==!1:!0},h=()=>{if(i)return;let b=a?.host;if(!b||typeof b.request!="function"){m.markFailure("Host request API is unavailable",Date.now()),c();return}if(!p()){l&&_(),m.markFailure("Gateway connection is offline or lacks read access",Date.now()),c();return}if(l)return;l=!0;let s=++u,d=typeof AbortController=="function"?new AbortController:null;f=d,Ke(b,{timeoutMs:X,signal:d?.signal}).then(S=>{i||s!==u||(m.applyResponse(S,Date.now()),c())},S=>{if(i||s!==u)return;let F=S?.code,M=F==="REQUEST_TIMEOUT"?"REQUEST_TIMEOUT: no completion by the 3000 ms deadline; request not retried":F==="ABORTED"?"Telemetry request cancelled":`Telemetry request failed: ${S?.message??"unknown error"}`;m.markFailure(M,Date.now()),c()}).finally(()=>{s===u&&(l=!1,f=null)})},g=setInterval(h,1e3),y=setInterval(c,Oe),x=a?.host?.subscribe?.(()=>{if(!i){if(!p()){l&&_(),m.markFailure("Gateway connection is offline or lacks read access",Date.now()),c();return}h(),c()}}),w=()=>{if(i)return;i=!0,clearInterval(g),clearInterval(y),_(),typeof x=="function"&&x();let b=a?.signal;b&&typeof b.removeEventListener=="function"&&b.removeEventListener("abort",w),n.root.remove()},v=a?.signal;return v&&typeof v.addEventListener=="function"&&(v.aborted?w():v.addEventListener("abort",w,{once:!0})),c(),i||h(),{update(b){i||(a=b,c())},dispose:w}}function et(e,t){let r=e.ownerDocument??t?.host?.document??globalThis.document;if(!r)throw new Error("ClawCopter widget requires a document to render");let n=r.createElement("style");n.setAttribute(ze,""),n.textContent=Ve;let a=`cc-telemetry-title-${Math.random().toString(36).slice(2,10)}`,i=Qe(r,a);return e.append(n,i.root),Xe(t)?Ze(e,t,r,i,t?.props?.widget?.props?.fixture):Je(e,t,r,i)}var ut={id:$e,activate(e){let t=e.ui.registerWidget({id:Ue,label:"ClawCopter telemetry",mount(r,n){return et(r,n)}});return()=>{typeof t=="function"&&t()}}};export{$e as PLUGIN_ID,X as REQUEST_TIMEOUT_MS,Ue as WIDGET_ID,ut as default,et as mountWidget,Ke as requestWithDeadline};
