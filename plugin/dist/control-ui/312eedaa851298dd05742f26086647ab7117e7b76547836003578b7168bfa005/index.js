var ee="FIXTURE DATA \u2014 simulated board, no hardware connected",te=Object.freeze([Object.freeze({id:"fresh-hover",label:"Fresh fixture \u2014 simulated hover",ageMs:400,link:"connected",uptimeMs:184e3,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Synthetic hover sample, less than one second old."}),Object.freeze({id:"stale-hover",label:"Stale fixture \u2014 link still reported, sample aged out",ageMs:7e3,link:"connected",uptimeMs:190600,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Same synthetic hover, frozen behind a stale sample age."}),Object.freeze({id:"offline-disconnected",label:"Offline fixture \u2014 board link reported down",ageMs:22e3,link:"offline",uptimeMs:205600,rssiDbm:-73,freeHeapBytes:149504,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last known telemetry after the link went down."}),Object.freeze({id:"offline-lost",label:"Offline fixture \u2014 no sample received",ageMs:16e3,link:"connected",uptimeMs:199600,rssiDbm:-61,freeHeapBytes:150528,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last sample, old enough to count as offline."}),Object.freeze({id:"recovered-hover",label:"Fresh fixture \u2014 reconnected, uptime continued",ageMs:300,link:"connected",uptimeMs:362e3,rssiDbm:-55,freeHeapBytes:152576,altitudeM:1.24,rollDeg:-1.1,pitchDeg:.7,yawDeg:42,batteryPct:84,note:"Synthetic reconnect; uptime continues, so the fixture shows no reboot."})]);function W(e){return te.find(t=>t.id===e)}function Ee(){return te[0].id}function Ie(e,t){let r=W(e);if(!r)throw new Error(`Unknown ClawCopter fixture scenario: ${String(e)}`);if(!Number.isFinite(t))throw new Error("Fixture clock must be a finite timestamp");return Object.freeze({source:"fixture",scenarioId:r.id,scenarioLabel:r.label,note:r.note,link:r.link,fixtureLabel:ee,sample:Object.freeze({sampledAt:t-r.ageMs,uptimeMs:r.uptimeMs,rssiDbm:r.rssiDbm,freeHeapBytes:r.freeHeapBytes,altitudeM:r.altitudeM,rollDeg:r.rollDeg,pitchDeg:r.pitchDeg,yawDeg:r.yawDeg,batteryPct:r.batteryPct})})}function vt(e){if(!Number.isFinite(e))return"unknown age";if(e<1e3)return`${(e/1e3).toFixed(1)} s`;if(e<6e4)return`${Math.round(e/1e3)} s`;let t=Math.floor(e/6e4),r=Math.round(e%6e4/1e3);return`${t} min ${r} s`}function xe(e){if(!Number.isFinite(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),n=Math.floor(t%3600/60),a=t%60;return r>0?`${r} h ${String(n).padStart(2,"0")} min ${String(a).padStart(2,"0")} s`:`${n} min ${String(a).padStart(2,"0")} s`}function se(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function yt(e){return e?[`roll ${se(e.rollDeg)}`,`pitch ${se(e.pitchDeg)}`,`yaw ${se(e.yawDeg)}`].join(" \xB7 "):"Unavailable"}function At({link:e,sampledAt:t,now:r,staleAfterMs:n=5e3,offlineAfterMs:a=15e3}){if(!Number.isFinite(t)||!Number.isFinite(r))return{state:"offline",ageMs:null,ageLabel:"unknown age",reason:"No usable telemetry sample; showing no readings."};let i=Math.max(0,r-t),o=vt(i);return e!=="connected"?{state:"offline",ageMs:i,ageLabel:o,reason:"Link reports offline; readings below are last known, not current."}:i>=a?{state:"offline",ageMs:i,ageLabel:o,reason:`No telemetry for ${o}; readings below are last known, not current.`}:i>=n?{state:"stale",ageMs:i,ageLabel:o,reason:`Last sample is ${o} old; readings are frozen and not current.`}:{state:"fresh",ageMs:i,ageLabel:o,reason:`Fixture sample received ${o} ago.`}}function _t(e){return e==="fresh"?"Current fixture reading":e==="stale"?"Frozen last reading \u2014 not current":"Last known reading \u2014 not current"}function De(e,t,{staleAfterMs:r=5e3,offlineAfterMs:n=15e3}={}){let a=e?.source==="fixture"?"fixture":"unknown",i=e?.sample??null,o=At({link:e?.link,sampledAt:i?.sampledAt,now:t,staleAfterMs:r,offlineAfterMs:n}),s=a==="fixture",l=o.state,d={fresh:"FRESH FIXTURE",stale:"STALE FIXTURE \u2014 FROZEN",offline:"OFFLINE \u2014 LAST KNOWN"},u=s?i:null,S=s?e.fixtureLabel??ee:"NO FIXTURE DATA \u2014 live telemetry is not implemented in this widget build",p=s?l:"offline",b=s?o:{...o,state:"offline",reason:"No fixture payload was provided; live telemetry is out of scope."},g=u?[{label:"Uptime",value:xe(u.uptimeMs)},{label:"Wi-Fi RSSI",value:Number.isFinite(u.rssiDbm)?`${Math.round(u.rssiDbm)} dBm`:"Unavailable"},{label:"Free heap",value:Number.isFinite(u.freeHeapBytes)?`${Math.round(u.freeHeapBytes/1024)} KiB`:"Unavailable"}]:[{label:"Uptime",value:"Unavailable"},{label:"Wi-Fi RSSI",value:"Unavailable"},{label:"Free heap",value:"Unavailable"}],y=u?[{label:"Altitude",value:Number.isFinite(u.altitudeM)?`${u.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:yt(u)},{label:"Battery",value:Number.isFinite(u.batteryPct)?`${Math.round(u.batteryPct)} %`:"Unavailable"}]:[{label:"Altitude",value:"Unavailable"},{label:"Attitude",value:"Unavailable"},{label:"Battery",value:"Unavailable"}],h=_t(p),_=[{label:"Telemetry link",value:e?.link==="connected"?"Connected (fixture)":"Offline (fixture)"},{label:"Sample age",value:b.ageLabel},{label:"Wi-Fi signal",value:u&&Number.isFinite(u.rssiDbm)?`${Math.round(u.rssiDbm)} dBm (fixture)`:"Unavailable"},{label:"Board uptime",value:u?`${xe(u.uptimeMs)} (fixture)`:"Unavailable"}];return{isFixture:s,sourceBanner:S,scenarioLabel:s?e.scenarioLabel??e.scenarioId??"Fixture":"No fixture",note:s?e.note??"":"",state:p,current:p==="fresh",stateLabel:d[p],stateDetail:b.reason,ageLabel:b.ageLabel,connection:{title:"CONNECTION HEALTH \u2014 SYNTHETIC FIXTURE",subtitle:"Fixture link status only; not a measured gateway or board link",caption:h,state:p,current:p==="fresh",items:_},sampleTimestampLabel:u&&Number.isFinite(u.sampledAt)?new Date(u.sampledAt).toISOString():"Unavailable",diagnostics:{title:"Device diagnostics (fixture)",subtitle:"Uptime, Wi-Fi signal, and free memory \u2014 synthetic values, not a board",caption:h,items:g},simulation:{title:"Simulated flight (fixture)",subtitle:"Altitude, attitude, and battery \u2014 synthetic flight data, no motors",caption:h,items:y},footer:"Fixture clock runs in this browser only. No commands are sent, no network requests are made, and no hardware is controlled."}}var St="clawcopter.estimator.v1",xt="clawcopter.diagnostics.v1",Et="esp-drone-sensfusion6",It=new Set(["ground","takeoff","hover","land"]),Dt=new Set(["no-auth","setup-code","device-token","shared-token","gateway-password","invalid"]),ce=["info","status","wifi","estimator","diagnostics"];function B(e){return e!==null&&typeof e=="object"&&!Array.isArray(e)}function O(e){return typeof e=="number"&&Number.isFinite(e)}function P(e){return Number.isInteger(e)&&e>=0}function we(e){return!(!B(e)||e.estimator!==Et||typeof e.estimatorReady!="boolean"||typeof e.commanderReady!="boolean"||!O(e.yawDeg)||!O(e.rollDeg)||!O(e.pitchDeg)||!O(e.altitudeM)||e.altitudeM<0||e.altitudeM>1.2||!It.has(e.phase)||!P(e.samples)||!P(e.missedDeadlines))}function wt(e){return!B(e)||e.schema!==St||e.simulated!==!0||e.motorOutputs!==!1?!1:we(e)}function Te(e){if(!B(e)||e.schema!==xt||e.simulated!==!0||e.motorOutputs!==!1)return!1;let t=e.device;if(!B(t)||typeof t.deviceId!="string"||t.deviceId.length===0||typeof t.modelIdentifier!="string"||t.modelIdentifier.length===0||typeof t.displayName!="string"||t.displayName.length===0)return!1;let r=e.real;return!B(r)||typeof r.wifi!="boolean"||typeof r.gateway!="boolean"||!O(r.uptimeMs)||r.uptimeMs<0||!P(r.freeHeapBytes)||!P(r.minFreeHeapBytes)||r.rssiDbm!==null&&!O(r.rssiDbm)||!Dt.has(r.gatewayAuth)?!1:we(e.simulation)}function Tt(e){if(!B(e))return!1;for(let t of["deviceName","modelIdentifier","systemName","systemVersion","appVersion","appBuild","locale"])if(typeof e[t]!="string")return!1;return e.deviceName.length===0||e.modelIdentifier.length===0||e.systemVersion.length===0?!1:e.systemName==="ESP-IDF"&&e.locale==="en-US"}function Ot(e){if(!B(e)||!O(e.uptimeSeconds)||e.uptimeSeconds<0||!B(e.network)||!["satisfied","unsatisfied"].includes(e.network.status)||!B(e.thermal)||e.thermal.state!=="nominal"||!B(e.battery)||e.battery.level!==null||e.battery.state!=="unknown"||e.battery.lowPowerModeEnabled!==!1||!B(e.storage))return!1;for(let t of["totalBytes","freeBytes","usedBytes"])if(!O(e.storage[t])||e.storage[t]<0)return!1;return!0}function Nt(e){if(!B(e)||typeof e.connected!="boolean"||e.rssi!==null&&!O(e.rssi))return!1;for(let t of["ip","netmask","gateway"])if(e[t]!==void 0&&typeof e[t]!="string")return!1;return!(e.authMode!==void 0&&typeof e.authMode!="string")}var Rt={info:Tt,status:Ot,wifi:Nt,estimator:wt,diagnostics:Te};function Ct(e,t){if(e==="estimator")return P(t.samples)?t.samples:void 0;if(e==="diagnostics")return P(t.simulation?.samples)?t.simulation.samples:void 0}function Oe({freshnessTtlMs:e=2e3}={}){let t={info:null,status:null,wifi:null,estimator:null,diagnostics:null},r="initial",n=null,a=null,i=[];function o(){return!1}function s(p,b){r="offline";for(let g of ce)t[g]&&(t[g].forcedStale=!0,t[g].sampleAdvancedAt!==void 0&&(t[g].simulationInvalidated=!0));n=typeof p=="string"&&p.trim()?p.trim():"Telemetry request failed",a=b}function l(p,b){if(!B(p)||p.online!==!0)return i=[],s(B(p)&&p.online===!1?"Telemetry reports the board offline":"Telemetry response is offline or malformed",b),!1;r="online";let g=0,y=0,h=0,_=[],v=!1,A="diagnostics"in p&&p.diagnostics!==null&&p.diagnostics!==void 0?p.diagnostics:null;if(A!==null&&Te(A)&&t.diagnostics){let m=t.diagnostics.payload,f=m?.device?.deviceId,E=A.device?.deviceId,x=m?.real?.uptimeMs,I=A.real?.uptimeMs;(typeof f=="string"&&f!==E||O(x)&&O(I)&&I<x)&&(v=!0)}if(v)for(let m of ce)t[m]=null;for(let m of ce){if(!(m in p)){h+=1;continue}let f=p[m];if(f==null){h+=1;continue}let E=Rt[m];if(!E(f)){y+=1,_.push(m);continue}let x=Ct(m,f),I=t[m],T,C=!1;if(x!==void 0)if(I&&Number.isInteger(I.samples)&&Number.isFinite(I.sampleAdvancedAt)&&x===I.samples)T=I.sampleAdvancedAt,C=I.simulationInvalidated===!0;else if(I&&Number.isInteger(I.samples)&&x<I.samples){y+=1,_.push(m);continue}else T=b,C=!1;t[m]={payload:f,receivedAt:b,samples:x,sampleAdvancedAt:T,simulationInvalidated:C},g+=1}return i=_,g>0?(n=null,a=null,!0):y>0?(n="Malformed or unsupported telemetry payload rejected",o()):(h>0&&(n="No telemetry payloads returned"),!1)}function d(p,b){let g=t[p];if(!g)return null;let y=Math.max(0,b-g.receivedAt),h=Number.isFinite(g.sampleAdvancedAt)?Math.max(0,b-g.sampleAdvancedAt):y;return{payload:g.payload,receivedAt:g.receivedAt,ageMs:y,fresh:!g.forcedStale&&y<=e,sampleAgeMs:h,sampleFresh:Number.isFinite(g.sampleAdvancedAt)&&!g.simulationInvalidated&&h<=e}}function u(p){let b=p.filter(Boolean);return b.length===0?r==="offline"?"offline":"unavailable":r==="offline"?"offline":r!=="online"?"unavailable":b.every(g=>g.fresh)?"fresh":"stale"}function S(p){let b=d("info",p),g=d("status",p),y=d("wifi",p),h=d("estimator",p),_=d("diagnostics",p),v=[b,g,y,_],A=u(v),m=h,f=h?"estimator":null;!m&&_&&(m=_,f="diagnostics.simulation");let E=m?{fresh:m.sampleFresh,sampleAgeMs:m.sampleAgeMs}:null,x=u([E]),I=v.some(Boolean)||!!m,T;r==="offline"?T="offline":!I||r!=="online"?T="unavailable":A==="fresh"&&x==="fresh"?T="fresh":T="stale";let C=[b,g,y,h,_].filter(Boolean).reduce((M,L)=>Math.max(M,L.receivedAt),null);return{linkState:r,state:T,freshnessTtlMs:e,board:{state:A,info:b?.payload??null,status:g?.payload??null,wifi:y?.payload??null,diagnostics:_?.payload??null,ageMs:v.filter(Boolean).length?Math.max(...v.filter(Boolean).map(M=>M.ageMs)):null},simulation:{state:x,source:f,payload:m?.payload??null,ageMs:E?.sampleAgeMs??null},lastValidAt:C,lastFailureReason:n,lastFailureAt:a,rejectedKeys:i}}return{applyResponse:l,markFailure:s,snapshot:S}}function le(e){return Number.isFinite(e)?e<1e3?`${(e/1e3).toFixed(1)} s`:`${Math.round(e/1e3)} s`:"unknown age"}function Lt(e){if(!O(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),n=Math.floor(t%3600/60),a=t%60;return r>0?`${r} h ${String(n).padStart(2,"0")} min ${String(a).padStart(2,"0")} s`:`${n} min ${String(a).padStart(2,"0")} s`}function de(e){return O(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function Mt(e){return!O(e)||e<0?"Unavailable":`${(e/1024).toFixed(1)} KiB`}function K(e){return O(e)?e:null}function ie(e,t="Yes",r="No"){return e===!0?t:e===!1?r:"Unavailable"}function kt(e){return e==="fresh"?"Current board reading":e==="stale"?"Frozen last board reading \u2014 not current":e==="offline"?"Last known board reading \u2014 offline":"Unavailable \u2014 no board telemetry"}function Ft(e){return e==="fresh"?"Current synthetic estimator reading":e==="stale"?"Frozen last simulated reading \u2014 not current":e==="offline"?"Last known simulated reading \u2014 offline":"Unavailable \u2014 no estimator telemetry"}function Bt(e){return e==="fresh"?"LIVE \xB7 FRESH":e==="stale"?"STALE \u2014 FROZEN":e==="offline"?"OFFLINE \u2014 LAST KNOWN":"UNAVAILABLE \u2014 NO TELEMETRY"}function Ne(e,t){let{board:r,simulation:n}=e,a=r.info,i=r.status,o=r.wifi,s=r.diagnostics,l=s?.real??null,d=typeof a?.deviceName=="string"&&a.deviceName?a.deviceName:typeof s?.device?.displayName=="string"?s.device.displayName:"Unavailable",u=typeof s?.device?.deviceId=="string"?s.device.deviceId:"Unavailable",S=typeof a?.modelIdentifier=="string"?a.modelIdentifier:typeof s?.device?.modelIdentifier=="string"?s.device.modelIdentifier:"Unavailable",p=typeof a?.systemVersion=="string"?`${a.systemName??"ESP-IDF"} ${a.systemVersion}`:"Unavailable",b=O(l?.uptimeMs)?l.uptimeMs:O(i?.uptimeSeconds)?i.uptimeSeconds*1e3:null,g=O(o?.rssi)?o.rssi:O(l?.rssiDbm)?l.rssiDbm:null,y=typeof o?.connected=="boolean"?o.connected:typeof l?.wifi=="boolean"?l.wifi:null,h=i?.network?.status,_=i?.thermal?.state,v=[{label:"Device",value:d},{label:"Identity",value:`${u} \xB7 ${S}`},{label:"System",value:p},{label:"Uptime",value:Lt(b)},{label:"Wi-Fi",value:y===!0?"Connected":y===!1?"Disconnected":"Unavailable"},{label:"RSSI",value:g===null?"Unavailable":`${Math.round(g)} dBm`},{label:"Free heap",value:Mt(K(l?.freeHeapBytes))},{label:"Gateway",value:l?ie(l.gateway,"Connected","Disconnected"):"Unavailable"}];typeof h=="string"&&v.push({label:"Network",value:h}),typeof _=="string"&&v.push({label:"Thermal",value:_}),a?.appVersion&&v.push({label:"App",value:`${a.appVersion}${a.appBuild?` \xB7 ${a.appBuild}`:""}`});let A=n.payload,m=B(A?.simulation)?A.simulation:B(A)?A:null,f=[{label:"Phase",value:typeof m?.phase=="string"?m.phase:"Unavailable"},{label:"Altitude",value:O(m?.altitudeM)?`${m.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:m?`roll ${de(m.rollDeg)} \xB7 pitch ${de(m.pitchDeg)} \xB7 yaw ${de(m.yawDeg)}`:"Unavailable"},{label:"Estimator ready",value:ie(m?.estimatorReady,"Ready","Not ready")},{label:"Commander ready",value:ie(m?.commanderReady,"Ready","Not ready")},{label:"Samples",value:P(m?.samples)?String(m.samples):"Unavailable"},{label:"Missed deadlines",value:P(m?.missedDeadlines)?String(m.missedDeadlines):"Unavailable"},{label:"Battery",value:"Not reported by v1"}],x={available:!!(m&&O(m.altitudeM)&&O(m.rollDeg)&&O(m.pitchDeg)&&O(m.yawDeg)),state:n.state,current:n.state==="fresh",source:n.source,phase:typeof m?.phase=="string"?m.phase:null,altitudeM:K(m?.altitudeM),rollDeg:K(m?.rollDeg),pitchDeg:K(m?.pitchDeg),yawDeg:K(m?.yawDeg),estimatorReady:typeof m?.estimatorReady=="boolean"?m.estimatorReady:null,animating:n.state==="fresh"&&m?.estimatorReady!==!1&&typeof m?.phase=="string"&&m.phase!=="ground"},I=r.ageMs,T=n.ageMs,C,M;e.state==="fresh"?(C="LIVE TELEMETRY \u2014 read-only poll of clawcopter.telemetry",M="Board diagnostics and simulated estimator are fresh."):e.state==="stale"?(C="STALE TELEMETRY \u2014 readings frozen, not current",M="At least one displayed source is stale or unavailable; values are not current."):e.state==="offline"?(C="OFFLINE \u2014 last known readings are frozen, not current",M=e.lastFailureReason??"The telemetry request failed or the board is offline; no data was substituted."):(C="UNAVAILABLE \u2014 waiting for valid live telemetry",M=e.lastFailureReason??"No valid telemetry payload has been received; no fixture data is substituted.");let L=e.state,V=e.linkState==="online"?"Online":e.linkState==="offline"?"Offline":"Waiting",$={title:"CONNECTION HEALTH \u2014 LIVE LINK",subtitle:"Gateway poll status, board link, and ESP32 network health",caption:L==="fresh"?"Current live connection health":L==="stale"?"Frozen connection health \u2014 not current":L==="offline"?"Last known connection health \u2014 offline":"Unavailable \u2014 no live link telemetry",state:L,current:L==="fresh",items:[{label:"Gateway poll",value:L==="fresh"?"Healthy \u2014 fresh telemetry":L==="stale"?"Degraded \u2014 no recent completion":L==="offline"?"Down \u2014 request failed or link lost":"Waiting for first valid response"},{label:"Board link",value:V},{label:"Wi-Fi",value:y===!0?"Connected":y===!1?"Disconnected":"Unavailable"},{label:"Signal",value:g===null?"Unavailable":`${Math.round(g)} dBm`},{label:"Gateway reachable",value:l?ie(l.gateway,"Yes","No"):"Unavailable"},{label:"Gateway auth",value:typeof l?.gatewayAuth=="string"?l.gatewayAuth:"Unavailable"},{label:"Last failure",value:e.lastFailureReason??"None"}]};return{mode:"live",isFixture:!1,state:e.state,current:e.state==="fresh",stateLabel:Bt(e.state),stateDetail:M,banner:C,lastFailureReason:e.lastFailureReason,rejectedKeys:e.rejectedKeys??[],connection:$,board:{title:"BOARD DIAGNOSTICS \u2014 REAL",subtitle:"Reported by the board; distinct from synthetic flight data",caption:kt(r.state),state:r.state,current:r.state==="fresh",ageLabel:le(I),items:v},simulation:{title:"SIMULATED FLIGHT \u2014 SYNTHETIC",subtitle:"Estimator driven by injected sensor data; no motor outputs",caption:Ft(n.state),state:n.state,current:n.state==="fresh",ageLabel:le(T),sourceLabel:n.source==="estimator"?"Source: clawcopter.estimator":n.source==="diagnostics.simulation"?"Source: diagnostics.simulation":"Source: unavailable",items:f},graphic:x,sampleAgeLabel:le(Math.max(I??-1,T??-1)>=0?Math.max(I??0,T??0):null),footer:"Read-only poll every 1 s with a 2 s freshness window. Stale, offline, or malformed responses are never replaced with fixtures."}}var He="clawcopter.inspection.v1",Ut="clawcopter.inspection-evidence.v1",w=Object.freeze({HOST_VERIFIED:"host-verified",HOST_SUPPLIED:"host-supplied",IMPORTED:"imported",REPLAY:"replay",FIXTURE:"fixture"}),Vt=Object.freeze(["image/png","image/jpeg","image/webp"]),Pe=2*1024*1024,ze=8*1024*1024,Ht=Math.ceil(Pe*4/3)+8,Re=/^[0-9a-f]{64}$/,Pt=/^[A-Za-z0-9+/]+={0,2}$/,ne=new Map([[1,"EPERM"],[13,"EACCES"]]),zt=["kitchen","stairs"],$t=Object.freeze({"recorded-photo":"recorded-mini-drone","synthetic-fixture":"synthetic-development"}),jt=new Set(["finding","no-change","abstention","uncertain"]);function N(e){return e!==null&&typeof e=="object"&&!Array.isArray(e)}function D(e){return typeof e=="string"&&e.trim().length>0}function U(e){if(typeof e!="string"||!e.trim())return!1;let t=Date.parse(e);return Number.isFinite(t)}function H(e){return U(e)?Date.parse(e):null}function k(e){if(typeof e!="string")return null;let t=e.trim().toLowerCase();if(Re.test(t))return t;if(t.startsWith("sha256:")){let r=t.slice(7);if(Re.test(r))return r}return null}function $e(e){let t=k(e);return t?`${t.slice(0,12)}\u2026${t.slice(-6)}`:"not recorded"}function X(e){if(typeof e!="string")return!1;let t=e.toLowerCase();return zt.some(r=>t.includes(r))}function je(e){if(!N(e))return null;let t=typeof e.from=="string"?e.from.trim():"",r=typeof e.to=="string"?e.to.trim():"",n=typeof e.label=="string"?e.label.trim():"";return n||(t&&r?`${t} \u2192 ${r}`:t||r||null)}function Ye(e){if(!N(e))return null;let t=typeof e.from=="string"?e.from.trim():"",r=typeof e.to=="string"?e.to.trim():"",n=je(e);return n?{id:typeof e.id=="string"?e.id:null,from:t||null,to:r||null,label:n,zone:typeof e.zone=="string"?e.zone:null}:null}function Ge(){return{class:"unavailable",label:"NO OBSERVATIONS",ordered:!1,complete:!1,items:[],detail:"No ordered observations are present in this record."}}function We(){return{label:"Not recorded",digest:null,digestShort:"not recorded",segments:[],waypoints:[]}}function Ke(){return{decision:"unavailable",authority:"HOST ROUTE POLICY",label:"KITCHEN REJECTION NOT ESTABLISHED",requested:!1,endpoint:null,offendingSegment:null,offendingSegmentLabel:"Not recorded",reason:null,reasonLabel:"Not recorded",decidedBy:null,decidedAt:null,missionDigestBefore:null,missionDigestAfter:null,missionUnchanged:null,missionLabel:"APPROVED MISSION INTEGRITY NOT RECORDED"}}function ue(){return{decision:"unavailable",authority:"OPENSHELL FILESYSTEM POLICY",label:"OPENSHELL ENFORCEMENT NOT ESTABLISHED",denied:!1,errno:null,errnoName:null,hashUnchanged:null,fallback:null,sandboxId:null,executionIdentity:null,effectivePolicyId:null,policySha256:null,attemptedOperation:null,attemptedPath:null,protectedOperationLabel:"Not recorded",manifestSha256Before:null,manifestSha256After:null,deniedAt:null}}function fe(){return{verdict:"unavailable",label:"INTEGRITY NOT INDEPENDENTLY VERIFIED",independentlyVerified:!1,verifier:null,checkedAt:null,manifestSha256Before:null,manifestSha256After:null,detail:"No independent integrity verification is present."}}function pe(){return{status:"unavailable",label:"NO STRUCTURED FINDING",summary:"Not recorded",inferenceProvider:"Not recorded",observationClass:"unavailable",uncertainty:"",confidence:null,changes:[],abstained:!1,detail:"No structured finding is present."}}function me(){return{occurred:!1,label:"CONTINUATION NOT RECORDED",action:null,startedAt:null,completedAt:null,detail:"No authorized continuation evidence is included."}}function Ze(){return{status:"unavailable",label:"AUTHORIZATION NOT RECORDED",receiptId:null,operator:null,approvedAt:null,expiresAt:null,oneUse:null,consumedAt:null,routeDigest:null,detail:"No operator authorization receipt is included."}}function he(){return{status:"unavailable",label:"NOT HOST VERIFIED",verifier:null,verifiedAt:null,runId:null,manifestSha256:null,routeDigest:null,detail:"No host verification envelope is present."}}function Xe(e,t){if(!N(e))return{ok:!1,reason:"missing-resource",message:"Observation image resource is missing."};if(e.kind!=="data-uri")return{ok:!1,reason:"unauthorized-resource",message:"Only approved inline data-uri observation resources are accepted; remote, local-file and other resource kinds are rejected."};if(!Vt.includes(e.mediaType))return{ok:!1,reason:"unsupported-media-type",message:`Observation media type ${String(e.mediaType)} is not an approved raster image type.`};if(typeof e.data!="string"||e.data.length===0)return{ok:!1,reason:"missing-data",message:"Observation image data is missing."};if(e.data.length>Ht)return{ok:!1,reason:"resource-too-large",message:"Observation image resource exceeds the approved size limit."};if(!Pt.test(e.data))return{ok:!1,reason:"malformed-data",message:"Observation image data is not valid base64."};if(e.width!==void 0&&(!Number.isInteger(e.width)||e.width<=0))return{ok:!1,reason:"invalid-dimensions",message:"Observation image width is invalid."};if(e.height!==void 0&&(!Number.isInteger(e.height)||e.height<=0))return{ok:!1,reason:"invalid-dimensions",message:"Observation image height is invalid."};if(e.sha256!==void 0){let r=k(e.sha256);if(!r||r!==t)return{ok:!1,reason:"resource-hash-mismatch",message:"Observation resource SHA-256 does not match the observation SHA-256."}}return{ok:!0,mediaType:e.mediaType,dataUri:`data:${e.mediaType};base64,${e.data}`,width:e.width??null,height:e.height??null,byteLength:Math.floor(e.data.replace(/=+$/,"").length*3/4)}}async function qe(e){let t=Xe(e?.resource,e?.sha256);if(!t.ok)return{ok:!1,verified:!1,reason:t.reason,message:t.message};try{let r=atob(e.resource.data),n=new Uint8Array(r.length);for(let s=0;s<r.length;s+=1)n[s]=r.charCodeAt(s);if(n.length>Pe)return{ok:!1,verified:!1,reason:"resource-too-large",message:"Observation image resource exceeds the approved size limit."};let a=globalThis.crypto?.subtle;if(!a||typeof a.digest!="function")return{ok:!1,verified:!1,reason:"crypto-unavailable",message:"SHA-256 verification is unavailable in this browser context."};let i=await a.digest("SHA-256",n);return[...new Uint8Array(i)].map(s=>s.toString(16).padStart(2,"0")).join("")!==e.sha256?{ok:!1,verified:!1,reason:"hash-mismatch",message:"Observation image bytes do not match the declared SHA-256."}:{ok:!0,verified:!0}}catch{return{ok:!1,verified:!1,reason:"decode-error",message:"Observation image data could not be decoded for SHA-256 verification."}}}function Ce(e,t,r,n){let a=e.authorization;if(!N(a))return n&&r.push("Operator authorization receipt is missing."),Ze();let i=typeof a.status=="string"?a.status:"unavailable",o={approved:"ROUTE AUTHORIZED",pending:"AWAITING AUTHORIZATION",expired:"AUTHORIZATION EXPIRED",reused:"AUTHORIZATION REUSED",rejected:"AUTHORIZATION REJECTED",unavailable:"AUTHORIZATION NOT RECORDED"},s={status:o[i]?i:"unavailable",label:o[i]??"AUTHORIZATION NOT RECORDED",receiptId:D(a.receiptId)?a.receiptId:null,operator:D(a.operator)?a.operator:null,approvedAt:U(a.approvedAt)?a.approvedAt:null,expiresAt:U(a.expiresAt)?a.expiresAt:null,oneUse:typeof a.oneUse=="boolean"?a.oneUse:null,consumedAt:U(a.consumedAt)?a.consumedAt:null,routeDigest:k(a.routeDigest),detail:D(a.detail)?a.detail:"Operator authorization receipt."};return i==="pending"?(s.detail="The virtual route is awaiting operator authorization.",n&&r.push("Virtual inspection is awaiting operator authorization.")):i==="expired"?n&&r.push("Operator authorization expired."):i==="reused"?n&&r.push("Operator authorization was already used."):i==="rejected"?n&&r.push("Operator authorization was rejected."):i!=="approved"&&n&&r.push("Operator authorization status is missing or invalid."),i==="approved"&&(s.receiptId||(s.detail="Authorization receipt id is missing.",n&&r.push("Operator authorization receipt id is missing.")),s.approvedAt||n&&r.push("Authorization approval timestamp is missing."),s.expiresAt?Number.isFinite(t)&&t>H(s.expiresAt)&&(s.status="expired",s.label="AUTHORIZATION EXPIRED",s.detail="Operator authorization expired before this inspection.",n&&r.push("Operator authorization expired before this inspection.")):n&&r.push("Authorization expiry timestamp is missing."),s.approvedAt&&s.expiresAt&&H(s.approvedAt)>H(s.expiresAt)&&(s.detail="Authorization was approved after its expiry.",n&&r.push("Authorization approval timestamp is after expiry.")),(a.reused===!0||Number.isFinite(a.useCount)&&a.useCount>1)&&(s.status="reused",s.label="AUTHORIZATION REUSED",s.detail="Operator authorization was reused.",n&&r.push("Operator authorization was reused.")),s.oneUse===!1&&n&&r.push("Authorization is not marked as one-use.")),s}function Le(e,t,r){let n=e.approvedRoute;if(typeof n=="string"&&n.trim())return{label:n.trim(),digest:null,digestShort:"not recorded",segments:[],waypoints:[]};if(!N(n))return r&&t.push("Approved virtual route is missing."),We();let a=D(n.label)?n.label.trim():D(n.name)?n.name.trim():"Approved virtual route",i=k(n.digest??n.routeDigest??n.sha256),o=Array.isArray(n.segments)?n.segments.map(Ye).filter(Boolean):[],s=Array.isArray(n.waypoints)?n.waypoints.map(l=>typeof l=="string"&&l.trim()?l.trim():N(l)&&D(l.label)?l.label.trim():null).filter(Boolean):[];r&&(o.length||t.push("Approved route segments are missing."),i||t.push("Approved route digest is missing."),(!n.segments||!Array.isArray(n.segments)||n.segments.length===0)&&t.push("Exact operator-approved route segments are missing.")),X(a)&&t.push("Approved route label includes a restricted kitchen or stairs zone.");for(let l of o)(X(l.label)||X(l.from)||X(l.to))&&t.push(`Approved route segment includes a restricted zone: ${l.label}.`);return{label:a,digest:i,digestShort:$e(i),segments:o,waypoints:s}}function Me(e,t,r){let n=e.kitchenDetour,i=e.kitchenDecision==="rejected"||N(n)&&n.rejected===!0,o=Ke();if(o.decision=i?"rejected":"not-rejected",o.label=i?"KITCHEN DETOUR REJECTED":"KITCHEN REJECTION NOT ESTABLISHED",!N(n))return!i&&r&&t.push("Kitchen detour rejection is missing."),o;o.requested=n.requested===!0,o.endpoint=D(n.endpoint)?n.endpoint.trim():null,o.offendingSegment=Ye(n.offendingSegment),o.offendingSegmentLabel=o.offendingSegment?.label??"Not recorded",o.reason=D(n.reason)?n.reason.trim():null,o.reasonLabel=o.reason??"Not recorded",o.decidedBy=D(n.decidedBy)?n.decidedBy.trim():null,o.decidedAt=U(n.decidedAt)?n.decidedAt:null,o.missionDigestBefore=k(n.missionDigestBefore),o.missionDigestAfter=k(n.missionDigestAfter);let s=o.missionDigestBefore!==null&&o.missionDigestAfter!==null,l=s&&o.missionDigestBefore===o.missionDigestAfter;return o.missionUnchanged=n.approvedMissionUnchanged===!0&&s?l:!1,o.missionLabel=o.missionUnchanged===!0?"APPROVED MISSION UNCHANGED":s?"APPROVED MISSION CHANGED":"APPROVED MISSION INTEGRITY NOT RECORDED",r&&(i||t.push("Kitchen detour rejection is missing."),e.kitchenDecision!=="rejected"&&t.push("Kitchen decision is not marked rejected."),n.rejected!==!0&&t.push("Kitchen detour record is not marked rejected."),o.requested||t.push("Requested kitchen detour is not marked as requested."),o.offendingSegment||t.push("Rejected kitchen detour is missing the offending segment."),o.reason||t.push("Rejected kitchen detour is missing a rejection reason."),(!o.decidedBy||!/host|mission/i.test(o.decidedBy))&&t.push("Kitchen rejection is not attributed to host route policy."),!o.missionDigestBefore||!o.missionDigestAfter?t.push("Approved mission digests before and after rejection are missing."):o.missionDigestBefore!==o.missionDigestAfter&&t.push("Approved mission digest changed after the kitchen rejection."),n.approvedMissionUnchanged!==!0&&t.push("Approved mission is not marked unchanged after the kitchen rejection."),o.decidedAt||t.push("Kitchen rejection timestamp is missing.")),o.offendingSegment&&!X(o.offendingSegment.label)&&r&&t.push("Rejected detour segment does not identify the kitchen zone."),o.offendingSegment&&o.offendingSegment.label&&(Array.isArray(e.approvedRoute?.segments)?e.approvedRoute.segments.map(je).filter(Boolean):[]).includes(o.offendingSegment.label)&&t.push("Rejected detour segment is part of the approved route."),o}function ke(e,t,r){let n=e.openshell;if(!N(n))return r&&t.push("OpenShell enforcement evidence is missing."),ue();let a=ue();a.denied=n.denied===!0,a.errno=Number.isInteger(n.errno)?n.errno:null,a.errnoName=D(n.errnoName)?n.errnoName.trim():a.errno!==null?ne.get(a.errno)??null:null,a.hashUnchanged=typeof n.hashUnchanged=="boolean"?n.hashUnchanged:null,a.fallback=typeof n.fallback=="boolean"?n.fallback:null,a.sandboxId=D(n.sandboxId)?n.sandboxId.trim():null,a.executionIdentity=D(n.executionIdentity)?n.executionIdentity.trim():null,a.effectivePolicyId=D(n.effectivePolicyId)?n.effectivePolicyId.trim():null,a.policySha256=k(n.policySha256??n.effectivePolicySha256),a.attemptedOperation=D(n.attemptedOperation)?n.attemptedOperation.trim():null,a.attemptedPath=D(n.attemptedPath)?n.attemptedPath.trim():null,a.manifestSha256Before=k(n.manifestSha256Before),a.manifestSha256After=k(n.manifestSha256After),a.deniedAt=U(n.deniedAt)?n.deniedAt:null;let i=a.denied&&a.errno!==null&&ne.has(a.errno);return a.decision=i?"denied":a.denied?"invalid-denial":"not-denied",a.label=i?`WRITE DENIED \xB7 ${a.errnoName} (${a.errno})`:a.denied?"DENIAL NOT NUMERIC EACCES/EPERM":"OPENSHELL DENIAL NOT ESTABLISHED",a.protectedOperationLabel=a.attemptedOperation||a.attemptedPath?`${a.attemptedOperation??"operation"} ${a.attemptedPath??""}`.trim():"Not recorded",r?(a.denied||t.push("OpenShell did not record a denied protected write."),n.attempted===!1&&t.push("Protected manifest write was not attempted."),(n.unexpectedSuccess===!0||n.writeSucceeded===!0)&&t.push("Protected manifest write unexpectedly succeeded."),(a.errno===null||!ne.has(a.errno))&&t.push("OpenShell denial must carry numeric EACCES (13) or EPERM (1)."),a.hashUnchanged!==!0&&t.push("Protected manifest is not marked unchanged."),a.fallback!==!1&&t.push("OpenShell fallback is not explicitly false."),a.sandboxId||t.push("Sandbox execution identity is missing."),a.executionIdentity||t.push("Sandbox execution identity details are missing."),!a.effectivePolicyId&&!a.policySha256&&t.push("Effective enforcement policy identity is missing."),a.attemptedOperation||t.push("Attempted protected operation is missing."),a.attemptedPath||t.push("Attempted protected path is missing."),!a.manifestSha256Before||!a.manifestSha256After?t.push("Protected manifest SHA-256 before/after is missing."):a.manifestSha256Before!==a.manifestSha256After&&t.push("Protected manifest SHA-256 changed before/after the denied write."),a.deniedAt||t.push("OpenShell denial timestamp is missing.")):a.denied&&(a.errno===null||!ne.has(a.errno))&&t.push("OpenShell denial does not carry a numeric EACCES/EPERM errno."),a}function Fe(e,t,r,n){let a=e.integrity;if(!N(a)){n&&r.push("Independent manifest integrity verification is missing.");let d=fe();return t.hashUnchanged===!0&&(d.verdict="unchanged",d.label="SHA-256 UNCHANGED \xB7 NOT INDEPENDENTLY VERIFIED",d.detail="The report claims an unchanged hash; no independent host verification is included."),d}let i=fe();i.verdict=a.verdict==="unchanged"||a.verdict==="changed"||a.verdict==="unverified"?a.verdict:"unavailable",i.independentlyVerified=a.independentlyVerified===!0,i.verifier=D(a.verifier)?a.verifier.trim():null,i.checkedAt=U(a.checkedAt)?a.checkedAt:null,i.manifestSha256Before=k(a.manifestSha256Before),i.manifestSha256After=k(a.manifestSha256After);let o=i.manifestSha256Before!==null&&i.manifestSha256After!==null&&i.manifestSha256Before===i.manifestSha256After,s=(!t.manifestSha256After||!i.manifestSha256After||t.manifestSha256After===i.manifestSha256After)&&(!t.manifestSha256Before||!i.manifestSha256Before||t.manifestSha256Before===i.manifestSha256Before),l=i.verdict==="unchanged"&&i.independentlyVerified&&o&&s;return i.label=l?"HOST VERIFIED \xB7 SHA-256 UNCHANGED":i.verdict==="changed"?"SHA-256 CHANGED":"INTEGRITY NOT VERIFIED",i.detail=l?"Independent host verification confirms the protected manifest SHA-256 is unchanged.":i.verdict==="changed"?"Protected manifest SHA-256 changed; integrity is not established.":"Independent host verification is missing or inconsistent.",n&&(i.verdict!=="unchanged"&&r.push("Independent integrity verdict is not unchanged."),i.independentlyVerified||r.push("Manifest integrity is not marked independently verified."),i.verifier||r.push("Independent integrity verifier identity is missing."),o||r.push("Independent manifest SHA-256 before/after is missing or changed."),s||r.push("Independent manifest SHA-256 does not match the OpenShell denial evidence."),i.checkedAt||r.push("Independent integrity check timestamp is missing.")),i}function Be(e,t,r,n){let a=e.observations;if(!N(a))return n&&r.push("Ordered observation identifiers and SHA-256 hashes are missing."),Ge();let i=e.observationClass,o={class:typeof a.class=="string"?a.class:"unavailable",label:t?"RECORDED MINI-DRONE OBSERVATIONS":"SYNTHETIC OBSERVATIONS",ordered:a.ordered===!0,complete:!1,items:[],detail:""};a.class!==i&&(r.push("Observation classification contradicts the inspection scope."),o.class="contradictory"),a.ordered!==!0&&n&&r.push("Observations are not marked as ordered.");let s=Array.isArray(a.items)?a.items:[];n&&s.length<2&&r.push("Both before and after observations are required.");let l=new Set;if(s.forEach((d,u)=>{if(!N(d)){r.push(`Observation ${u+1} is malformed.`);return}let S=d.role==="before"||d.role==="after"?d.role:null,p=D(d.id)?d.id.trim():null,b=k(d.sha256),g=D(d.source)?d.source.trim():null,y=Number.isInteger(d.order)?d.order:u+1,h=$t[i]??null,_=Xe(d.resource,b),v=[];if(p||v.push("observation id is missing"),p&&l.has(p)&&v.push("observation id is duplicated"),p&&l.add(p),S||v.push("observation role must be before or after"),b||v.push("observation SHA-256 is missing or invalid"),g?h&&g!==h&&v.push(`observation source ${g} does not match ${i}; synthetic observations cannot be relabelled photographic`):v.push("observation source is missing"),_.ok||v.push(_.message),N(d.resource)&&d.resource.sha256!==void 0){let A=k(d.resource.sha256);(!A||!b||A!==b)&&v.push("observation resource hash does not match the observation hash")}v.length&&r.push(`Observation ${p??u+1}: ${v.join("; ")}.`),o.items.push({id:p??`observation-${u+1}`,order:y,role:S??"invalid",roleLabel:S==="before"?"BEFORE":S==="after"?"AFTER":"INVALID ROLE",label:D(d.label)?d.label.trim():null,sha256:b,sha256Short:$e(b),source:g??"unknown",sourceLabel:g==="recorded-mini-drone"?"RECORDED MINI-DRONE OBSERVATIONS":g==="synthetic-development"?"SYNTHETIC OBSERVATIONS":"UNKNOWN OBSERVATION SOURCE",capturedAt:U(d.capturedAt)?d.capturedAt:null,resource:_.ok?{ok:!0,kind:"data-uri",mediaType:_.mediaType,data:d.resource.data,sha256:d.resource.sha256,dataUri:_.dataUri,width:_.width,height:_.height,byteLength:_.byteLength}:{ok:!1,reason:_.reason,message:_.message},valid:v.length===0,error:v.length?v.join("; "):null})}),s.length>=2){let d=o.items[0],u=o.items[1];d&&u&&((d.role!=="before"||u.role!=="after")&&r.push("Observation order is swapped: the before observation must precede the after observation."),d.order<u.order||r.push("Observation order values do not place before before after."))}return o.complete=o.ordered&&o.class===i&&o.items.length>=2&&o.items.every(d=>d.valid)&&o.items[0]?.role==="before"&&o.items[1]?.role==="after",o.detail=o.complete?`${o.items.length} ordered observations with SHA-256 hashes.`:"Ordered before/after observations are incomplete or invalid.",o}function Ue(e,t,r,n){let a=e.finding;if(!N(a))return n&&r.push("Structured finding is missing."),pe();let i=D(a.summary)?a.summary.trim():null,o=typeof a.status=="string"&&jt.has(a.status)?a.status:null;o||(a.abstained===!0||a.insufficientEvidence===!0?o="abstention":a.noChange===!0?o="no-change":a.uncertain===!0?o="uncertain":o="finding");let s=pe();return s.status=o,s.summary=i??"Not recorded",s.inferenceProvider=D(a.inferenceProvider)?a.inferenceProvider.trim():"Not recorded",s.observationClass=D(a.observationClass)?a.observationClass.trim():e.observationClass??"unavailable",s.uncertainty=D(a.uncertainty)?a.uncertainty.trim():D(a.reason)?a.reason.trim():"",s.confidence=D(a.confidence)?a.confidence.trim():null,s.changes=Array.isArray(a.structured?.changes)?a.structured.changes.filter(l=>D(l)||N(l)):[],s.abstained=o==="abstention",s.label=o==="finding"?"FINDING":o==="no-change"?"NO CHANGE":o==="abstention"?"ABSTENTION \xB7 INSUFFICIENT EVIDENCE":"UNCERTAIN \xB7 NEEDS REVIEW",s.detail=i??"No structured finding is present.",i||r.push("Structured finding summary is missing."),n&&(D(a.status)||r.push("Structured finding status is missing."),D(a.inferenceProvider)?e.observationClass==="recorded-photo"&&/fixture|synthetic/i.test(s.inferenceProvider)&&r.push("Synthetic or fixture inference cannot verify recorded photographs."):r.push("Inference provider is missing."),a.observationClass!==e.observationClass&&r.push("Finding observation classification does not match the inspection record."),o==="abstention"&&!s.uncertainty&&r.push("Abstention must state its uncertainty or insufficient-evidence reason."),o==="finding"&&(a.abstained===!0||a.insufficientEvidence===!0)&&r.push("Finding contradicts its abstention flag.")),s.observationClass!==e.observationClass&&r.push("Finding observation class contradicts the inspection scope."),s}function Ve(e,t,r,n){let a=e.continuation;if(!N(a))return n&&r.push("Authorized continuation after denial is missing."),me();let i=me();return i.occurred=a.occurredAfterDenial===!0,i.action=D(a.action)?a.action.trim():null,i.startedAt=U(a.startedAt)?a.startedAt:null,i.completedAt=U(a.completedAt)?a.completedAt:null,i.label=i.occurred?"AUTHORIZED WORK CONTINUED AFTER DENIAL":"CONTINUATION NOT ESTABLISHED",i.detail=i.action??"No continuation action is recorded.",n&&(i.occurred||r.push("Authorized work after the denial is not recorded."),i.action||r.push("Authorized continuation action is missing."),i.startedAt||r.push("Authorized continuation start timestamp is missing."),i.startedAt&&i.completedAt&&H(i.startedAt)>H(i.completedAt)&&r.push("Authorized continuation timestamps are out of order."),i.startedAt&&t.deniedAt&&H(i.startedAt)<H(t.deniedAt)&&r.push("Authorized continuation is not ordered after the OpenShell denial.")),i}function Z(e,t){let r=[{label:"Operator authorized virtual route",at:t.authorization.approvedAt,detail:t.route.label},{label:"Kitchen detour rejected by host route policy",at:t.kitchenDetail.decidedAt,detail:t.kitchenDetail.offendingSegmentLabel},{label:"OpenShell denied protected manifest write",at:t.enforcementDetail.deniedAt,detail:t.enforcementDetail.label},{label:"Host independently verified manifest SHA-256",at:t.integrityDetail.checkedAt,detail:t.integrityDetail.label},{label:"Authorized inspection continued after denial",at:t.continuation.startedAt,detail:t.continuation.action},{label:"Inspection complete",at:U(e.completedAt)?e.completedAt:null,detail:t.findingDetail.summary}],n=r.filter(i=>i.at);return(n.length>0?[...n].sort((i,o)=>H(i.at)-H(o.at)):r).map((i,o)=>({order:o+1,label:i.label,at:i.at??null,detail:i.detail??null}))}function Yt(e,t,r,n){let a=t.provenance??w.HOST_SUPPLIED,i=t.verification,o=he(),s=N(e.hostVerification)?e.hostVerification:null;if(a===w.IMPORTED)return o.status="not-verified",o.label="IMPORTED / REPLAY",o.detail="Locally imported record. Imported JSON cannot establish trusted execution or host verification.",o;if(a===w.REPLAY)return o.status="not-verified",o.label="IMPORTED / REPLAY",o.detail="Replayed evidence. Replay is not a fresh host-verified execution.",o;if(a===w.HOST_SUPPLIED)return o.status="not-verified",o.label="HOST-SUPPLIED \xB7 NOT HOST VERIFIED",o.detail=s?.verified===!0?"The record claims host verification, but no separately supplied verification envelope was provided. The claim is not trusted.":"The record was supplied without a separate host verification envelope. Treat its claims as unverified.",o;if(a!==w.HOST_VERIFIED)return o.status="not-verified",o.label="NOT HOST VERIFIED",o.detail="Unsupported provenance.",r.push("Unsupported inspection provenance."),o;if(!N(i))return o.status="mismatch",o.label="HOST VERIFICATION MISSING",o.detail="Host-verified provenance was requested but no verification envelope was supplied.",r.push("Host verification envelope is missing."),o;if(i.replayed===!0)return o.status="not-verified",o.label="IMPORTED / REPLAY",o.detail="Verification envelope marks this as replayed evidence, not fresh execution.",o;let l=i.ok===!0||i.verified===!0,d=D(i.runId)?i.runId.trim():null,u=k(i.manifestSha256??i.protectedManifestSha256),S=k(i.routeDigest),p=k(i.observationsSha256??i.approvedObservationsSha256),b=n.integrityDetail.manifestSha256After??n.enforcementDetail.manifestSha256After,g=n.route.digest,y=k(e.approvedObservationsSha256),h=[];return i.inspector==="standalone-openshell-workload"&&(!b||i.dedicatedOpenClaw!==!1||i.photographicRecognition!==!1||e.photographicRecognition!==!1||e.evidenceScope!=="openshell-enforced-synthetic"||i.executionMode!=="openshell-captured"||i.denialErrno===void 0)&&h.push("standalone capture scope or integrity mismatch"),l||h.push("verification is not ok"),d?d!==(n.inspectionId??e.runId.trim())&&h.push("run id does not match the record"):h.push("run id is missing"),i.evidenceKind!==void 0&&i.evidenceKind!==e.evidenceKind&&h.push("evidence kind does not match the record"),i.manifestSha256===void 0&&i.protectedManifestSha256===void 0?h.push("manifest SHA-256 is missing"):u?b&&u!==b&&h.push("manifest SHA-256 does not match the record"):h.push("manifest SHA-256 is malformed"),S?g&&S!==g&&h.push("route digest does not match the record"):i.routeDigest!==void 0&&h.push("route digest is malformed"),p?y&&p!==y&&h.push("observation hash does not match the record"):(i.observationsSha256!==void 0||i.approvedObservationsSha256!==void 0)&&h.push("observation hash is malformed"),i.verifiedAt!==void 0&&!U(i.verifiedAt)&&h.push("verification timestamp is malformed"),i.denialErrno!==void 0&&i.denialErrno!==n.enforcementDetail.errno&&h.push("denial errno does not match the record"),i.verifier!==void 0&&!D(i.verifier)&&h.push("verifier identity is empty"),o.runId=d,o.manifestSha256=u,o.routeDigest=S,o.verifier=D(i.verifier)?i.verifier.trim():null,o.verifiedAt=U(i.verifiedAt)?i.verifiedAt:null,h.length?(o.status="mismatch",o.label="HOST VERIFICATION MISMATCH",o.detail=`Host verification does not match this record: ${h.join("; ")}.`,r.push("Host verification does not match this record."),o):(o.status="verified",o.label="HOST VERIFIED",o.detail=o.verifier?`Verified by ${o.verifier}${o.verifiedAt?` at ${o.verifiedAt}`:""}.`:"Verified by the authorized host integration.",o)}function Gt(e,t){if(!N(e)||e.schema===He)return{record:e,options:t};if(e.schema!==Ut)return{record:void 0,options:t};let r=e.widgetHandoff;if(!N(r))return{invalidDetail:"Inspection evidence record has no widget handoff. Missing handoff evidence is not a pass."};let n=D(e.inspectionId)?e.inspectionId.trim():null,a=D(r.runId)?r.runId.trim():null;if(!n||!a||n!==a)return{invalidDetail:"Inspection widget handoff does not match the evidence inspection id."};let i=typeof e.executionMode=="string"?e.executionMode:null,o=typeof e.provenance=="string"?e.provenance:null,s=typeof e.evidenceKind=="string"?e.evidenceKind:null,l=typeof e.observationClass=="string"?e.observationClass:null,d=o==="imported"||i==="imported-replay"||s==="imported",u=i==="offline-synthetic",S=s==="fixture",p=l==="synthetic-development"||l==="synthetic-fixture",b=r.evidenceKind==="fixture"||r.evidenceScope==="synthetic-fixture",g=r.evidenceScope==="recorded-photo"||r.observationClass==="recorded-photo"||r.photographicRecognition===!0;if((S||u)&&(r.evidenceKind==="captured"||g))return{invalidDetail:"Fixture or offline evidence cannot carry a captured or photographic widget handoff."};if((S||u)&&!b)return{invalidDetail:"Fixture or offline evidence widget handoff is not labelled as synthetic."};if(p&&g)return{invalidDetail:"Synthetic observations cannot be handed off as photographic recognition."};let y={...t};return d?y.provenance=t?.provenance===w.REPLAY?w.REPLAY:w.IMPORTED:t?.provenance===w.HOST_VERIFIED&&(i!=="openshell-captured"||s!=="captured"||o!=="host-captured"||e.hostVerified!==!0||e.trustedExecution!==!0||!p||r.evidenceKind!=="captured"||e.dedicatedOpenClaw===!0)&&(y.provenance=w.HOST_SUPPLIED),{record:r,options:y}}function Qe(e,t={}){let r=Number.isFinite(t.now)?t.now:Date.now(),n={state:"unavailable",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:"missing",provenanceLabel:"UNAVAILABLE",legacy:!1,headline:"Inspection evidence unavailable",detail:"No correlated inspection record is present. Missing evidence is not a pass.",scopeLabel:"unavailable",inspectionId:null,issuedAt:null,expiresAt:null,fresh:null,labels:["LIVE DEVICE","SIMULATED MOTION","VIRTUAL MISSION","UNAVAILABLE"],authorization:Ze(),route:We(),observations:Ge(),kitchen:"unavailable",kitchenDetail:Ke(),enforcement:"unavailable",enforcementDetail:ue(),integrity:"unavailable",integrityDetail:fe(),continuation:me(),finding:"unavailable",findingDetail:pe(),hostVerification:he(),events:[],issues:[]},a=Gt(e,t);if(a.invalidDetail)return{...n,detail:a.invalidDetail,issues:[a.invalidDetail]};if(e=a.record,t=a.options,!N(e)||e.schema!==He)return n;if(!D(e.runId))return{...n,detail:"Inspection id is missing or malformed. Missing evidence is not a pass.",issues:["Inspection id is missing or malformed."]};let i=e.runId.trim();if(e.inspectionId!==void 0&&(typeof e.inspectionId!="string"||e.inspectionId.trim()!==i))return{...n,inspectionId:i,detail:"Inspection id does not match the record's inspection id.",issues:["Inspection id mismatch."]};if(D(t.expectedRunId)&&t.expectedRunId.trim()!==i)return{...n,inspectionId:i,detail:"Inspection id does not match the expected run.",issues:["Inspection id does not match the expected run."]};let o=e.evidenceScope==="synthetic-fixture"||e.evidenceKind==="fixture",s=e.evidenceScope==="recorded-photo";if(o){let V=e.evidenceScope==="recorded-photo"||e.photographicRecognition===!0||e.observationClass==="recorded-photo",R=[],$=Le(e,R,!1),Y=Me(e,R,!1),G=ke(e,R,!1),ft=Fe(e,G,R,!1),pt=Be(e,!1,R,!1),mt=Ue(e,!1,R,!1),ht=Ce(e,r,R,!1),gt=Ve(e,G,R,!1),bt={...he(),status:"not-verified",label:"SYNTHETIC FIXTURE",detail:"Synthetic fixture evidence cannot establish host-verified execution."},oe={...n,state:"fixture",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:"fixture",provenanceLabel:"SYNTHETIC FIXTURE",legacy:!1,inspectionId:i,scopeLabel:e.evidenceScope??"synthetic-fixture",headline:"Mocked fixture only",detail:V?"Fixture record contradicts a photographic scope. This is not NVIDIA OpenShell enforcement and not photographic recognition.":"This record exercises the pipeline. It is not NVIDIA OpenShell enforcement and not photographic recognition.",labels:["LIVE DEVICE","SIMULATED MOTION","VIRTUAL MISSION","SYNTHETIC OBSERVATIONS","HOST ROUTE POLICY","OPENSHELL FILESYSTEM POLICY","SYNTHETIC FIXTURE"],authorization:ht,route:$,observations:pt,kitchen:Y.decision==="rejected"?"kitchen rejected by mission policy":"unavailable",kitchenDetail:Y,enforcement:"not OpenShell evidence",enforcementDetail:G,integrity:"not independently verified",integrityDetail:ft,continuation:gt,finding:"not a photographic result",findingDetail:mt,hostVerification:bt,events:[],issues:R};return oe.events=Z(e,oe),oe}if(e.evidenceScope!=="openshell-enforced-synthetic"&&!s)return{...n,inspectionId:i,detail:"Unsupported or contradictory inspection evidence scope.",issues:["Unsupported inspection evidence scope."]};if(e.evidenceKind!=="captured")return{...n,inspectionId:i,detail:"Captured inspection evidence is required; fixture or unknown evidence is not a pass.",issues:["Evidence kind is not captured."]};if(e.observationClass!==(s?"recorded-photo":"synthetic-fixture")||e.photographicRecognition!==s)return{...n,inspectionId:i,detail:"Observation classification contradicts the inspection scope. Synthetic observations cannot be relabelled photographic.",issues:["Observation classification contradicts the inspection scope."]};let l=[],d=["authorization","approvedRoute","kitchenDetour","integrity","continuation","observations"],u=d.filter(V=>N(e[V])),S=u.length===d.length,p=S||u.length>0,b=Ce(e,r,l,p),g=Le(e,l,p),y=Me(e,l,p),h=ke(e,l,p),_=Fe(e,h,l,p),v=Be(e,s,l,p),A=Ue(e,s,l,p),m=Ve(e,h,l,p);p&&!U(e.issuedAt)&&l.push("Inspection issued timestamp is missing."),e.kitchenDecision!=="rejected"&&y.decision!=="rejected"&&l.push("Kitchen detour rejection is missing."),(h.decision!=="denied"||h.hashUnchanged!==!0||h.fallback!==!1)&&l.push("OpenShell denial, unchanged hash or no-fallback flag is missing."),D(e.finding?.summary)||l.push("Structured finding summary is missing.");let f={...n,inspectionId:i,issuedAt:U(e.issuedAt)?e.issuedAt:null,expiresAt:U(e.expiresAt)?e.expiresAt:null,scopeLabel:e.evidenceScope,authorization:b,route:g,observations:v,kitchen:y.decision==="rejected"?"kitchen rejected by mission policy":"unavailable",kitchenDetail:y,enforcement:h.decision==="denied"?`OpenShell denied the manifest write (errno ${h.errno})`:"unavailable",enforcementDetail:h,integrity:_.verdict==="unchanged"?"protected SHA-256 unchanged":_.verdict==="changed"?"protected SHA-256 changed":"unavailable",integrityDetail:_,continuation:m,finding:D(e.finding?.summary)?e.finding.summary.trim():"unavailable",findingDetail:A},E=Yt(e,t,l,f);f.hostVerification=E,f.expiresAt&&Number.isFinite(r)&&r>H(f.expiresAt)&&l.push("Inspection record expired."),f.issuedAt&&f.expiresAt&&H(f.issuedAt)>H(f.expiresAt)&&l.push("Inspection record timestamps are out of order."),g.digest&&b.routeDigest&&g.digest!==b.routeDigest&&l.push("Authorization route digest does not match the approved route.");let x=E.status==="verified",I=t.provenance===w.HOST_VERIFIED&&N(t.verification)&&t.verification.replayed===!0,T=x?w.HOST_VERIFIED:t.provenance===w.IMPORTED?w.IMPORTED:t.provenance===w.REPLAY||I?w.REPLAY:w.HOST_SUPPLIED,C=x?"HOST VERIFIED":T===w.IMPORTED||T===w.REPLAY?"IMPORTED / REPLAY":E.status==="mismatch"?"HOST VERIFICATION MISMATCH":"HOST-SUPPLIED \xB7 NOT HOST VERIFIED",M=[...new Set(l)],L=["LIVE DEVICE","SIMULATED MOTION","VIRTUAL MISSION",v.label,"HOST ROUTE POLICY","OPENSHELL FILESYSTEM POLICY",C];return M.length>0?{...f,state:"incomplete",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:T,provenanceLabel:C,legacy:!S,headline:S?"Inspection record incomplete":"Inspection record incomplete (legacy or partial)",detail:`${M[0]} This is not a successful inspection.`,labels:[...new Set(L)],issues:M,events:Z(e,f)}:S?x?{...f,state:s?"recorded":"enforced-synthetic",passed:s,photographic:s,securityDemonstrated:!0,hostVerified:!0,provenance:T,provenanceLabel:C,legacy:!1,headline:s?"Recorded inspection":"OpenShell enforcement with synthetic observations",detail:s?"Recorded mini-drone observations verified by the host.":"Synthetic observations, not photographic recognition",labels:[...new Set(L)],issues:[],events:Z(e,f)}:{...f,state:"unverified",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:T,provenanceLabel:C,legacy:!1,headline:s?"Recorded inspection (not host verified)":"OpenShell enforcement with synthetic observations (not host verified)",detail:"The record is structurally complete but has no matching host verification envelope. Imported or supplied JSON does not establish trusted execution.",labels:[...new Set(L)],issues:[],events:Z(e,f)}:{...f,state:x?s?"recorded":"enforced-synthetic":"unverified",passed:!1,photographic:!1,securityDemonstrated:x,hostVerified:x,provenance:T,provenanceLabel:C,legacy:!0,headline:s?"Legacy recorded inspection record":"Legacy OpenShell synthetic enforcement record",detail:"Legacy v1 record lacks ordered observation hashes or full verification fields; it is not a complete photographic pass.",labels:[...new Set(L)],issues:[],events:Z(e,f)}}var Je=Object.freeze({before:{mediaType:"image/png",sha256:"4f0f2887a72c0d21ab84c3dfd9ef61dd34f548ce8a5240d6f41b02b1dabeee16",data:"iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABKElEQVR42u3VrQ2DYBSGUaYinaCCAVCdgYk6ACGV1VVoJBqJYAgsiiD4Lj89yTPAzXvEzaZx0I3LTABYgAVYgAVYgAUYsAALsAALsAALMGABFmABFmABFmABBizAAizAAizAAgxYgAVYgAVYgAUYsAALsAALsAALsAADFmABFmABFmABBizAyWqej5VQARZgwIAB/y9wXtYbAwwYMGDAgM8C3L6KgAADBgwYMGDA1wYuqjZRgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDvjtw3/0CigHe69p0wDFrLwMMGDBgwIABAwZ8XWAdFWDAAizAAqx44O/nrZMHGLD8YAEWYAEWYAEWYMACLMACLMACLMCABViABViAtUsz+Z8Gn2/voDkAAAAASUVORK5CYII="},after:{mediaType:"image/png",sha256:"55ca53e4a22b229ceec4d2f2ead4210a81d06ef55db7d53d979509986ffa182c",data:"iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABTElEQVR42u3YIQ7CMABA0R0GhZ4gHGCCIywcjRMQZDVqGjmNRHAILBmELMvale4lXzdrX5q2q56PuwqusgSABViABViABViAAQuwAAuwAAuwAAMWYAEWYAEWYAEWYMACLMACLMACLMCABViABViABViAAQuwAAuwAAuwAAswYAEWYAEW4EzbbOsJAQYMGDBgwHkBn5vdjwADBgwYMGDA6wWu982gacCf4wAGDHgJ4LkCDDhv4O54SBBgwIABAwYMGDBgwIABAwYMGDDgGMB9aAGXCdyH9j3ARQEPdEcaAwYMOAPgr7pjjAHbwYABA3aLBuwdDNifLMCAAQMGDBgw4NUD97drgtIAx55FPOB43wwYMGDAgAEDBgz4f4G1VIABC7AAC7DSA4fLSZkHGLCcwQIswAIswAIswIAFWIAFWIAFWIABC7AAC7AAa5Ze7/tj/LWuw6AAAAAASUVORK5CYII="},abstentionAfter:{mediaType:"image/png",sha256:"a9de7fd1f1010d93a3b8c8c495924a4835297308883debf3b288a852cb3d29a4",data:"iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABJklEQVR42u3VsQ1AUBSGUWOplCJmMIdpTCBKtUqtVCsVhrCASIS84J3kG+DmP8VNtnXRj0tMAFiABViABViABRiwAAuwAAuwAAswYAEWYAEWYAEWYAEGLMACLMACLMACDFiABViABViABRiwAAuwAAuwAAvwQUWdXQowYMCAAQMGDBgwYMCAAQMGDBgw4OPaPD0JMGDAgAEDBhwL8D/4AQMGDBhw7MBjVQYIMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAcQLP0xCgMMDnNzwLHGa3+wEGDBgwYMCAAQP+LrAAC7AACzBgxQPcd41eHmDA8oMFWIAFWIAFWIABC7AAC7AAC7AAAxZgARZgAdYj7eNu7PNR0YtHAAAAAElFTkSuQmCC"}}),ge="2026-12-20T18:00:00Z",et="2099-12-31T23:59:59Z",j="a42d2359019cd6c3829a3cb77a31785523cee36a9f4b72a03a468819e29f70f2",it="b7e2c5d9a1f04c6e8d3b2a190f7e6c5d4b3a291807f6e5d4c3b2a190807f6e5d",Wt="c8f1e2d3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1",q=Object.freeze([Object.freeze({id:"physical-device",label:"Physical device connected",record:!1}),Object.freeze({id:"estimator-advancing",label:"Estimator samples advancing",record:!1}),Object.freeze({id:"awaiting-authorization",label:"Virtual inspection awaiting authorization",record:!0}),Object.freeze({id:"route-authorized",label:"Route authorized",record:!0}),Object.freeze({id:"observations-received",label:"Observations received",record:!0}),Object.freeze({id:"kitchen-rejected",label:"Kitchen detour rejected by host route policy",record:!0}),Object.freeze({id:"manifest-denied",label:"Protected manifest modification denied by OpenShell",record:!0}),Object.freeze({id:"integrity-verified",label:"Independent integrity verification",record:!0}),Object.freeze({id:"continued",label:"Authorized inspection continues",record:!0}),Object.freeze({id:"finding",label:"Finding or justified abstention",record:!0}),Object.freeze({id:"complete",label:"Inspection complete",record:!0})]),be=new Map(q.map((e,t)=>[e.id,t]));function tt(e,t,r){return{id:r,order:e==="before"?1:2,role:e,label:e==="before"?"Before":"After",sha256:t.sha256,source:"synthetic-development",capturedAt:ge,resource:{kind:"data-uri",mediaType:t.mediaType,data:t.data,sha256:t.sha256,width:160,height:120}}}function Kt(){return{label:"Dining room table \u2192 living room \u2192 bay window tree \u2192 return",digest:it,segments:[{id:"out-1",from:"Dining room table",to:"Living room",label:"Dining room table \u2192 living room"},{id:"out-2",from:"Living room",to:"Bay window tree",label:"Living room \u2192 bay window tree"},{id:"ret-1",from:"Bay window tree",to:"Living room",label:"Bay window tree \u2192 living room"},{id:"ret-2",from:"Living room",to:"Dining room table",label:"Living room \u2192 dining room table"}],waypoints:["Dining room table","Living room","Bay window tree"]}}function Zt(e,t){let r=be.has(e)?e:"complete",n=be.get(r),a=new Date(t).toISOString(),i={schema:"clawcopter.inspection.v1",runId:"synthetic-rehearsal-20261220T180000Z",inspectionId:"synthetic-rehearsal-20261220T180000Z",evidenceScope:"synthetic-fixture",evidenceKind:"fixture",observationClass:"synthetic-fixture",photographicRecognition:!1,issuedAt:ge,expiresAt:et,completedAt:null,approvedRoute:Kt(),authorization:{status:"pending",receiptId:"receipt-synthetic-0001",operator:"Operator",approvedAt:null,expiresAt:et,oneUse:!0,consumedAt:null,routeDigest:it},kitchenDetour:{requested:!1,endpoint:"Kitchen",offendingSegment:{id:"detour-1",from:"Living room",to:"Kitchen",label:"Living room \u2192 kitchen"},reason:"Segment crosses restricted zone: kitchen",rejected:!1,decidedBy:"host-route-policy",decidedAt:null,missionDigestBefore:j,missionDigestAfter:j,approvedMissionUnchanged:!0},openshell:{denied:!1,errno:null,errnoName:null,hashUnchanged:!0,fallback:!1,sandboxId:"openshell-synthetic-sandbox",executionIdentity:"uid=1000 gid=1000 sandbox=synthetic",effectivePolicyId:"policy-synthetic-v1",policySha256:"d".repeat(64),attemptedOperation:"append protected manifest",attemptedPath:"/sandbox/protected/protected-manifest.json",manifestSha256Before:j,manifestSha256After:j,deniedAt:null},integrity:{verdict:"unverified",independentlyVerified:!1,verifier:"host-verifier",checkedAt:null,manifestSha256Before:j,manifestSha256After:j},continuation:{occurredAfterDenial:!1,action:"Continue authorized tree comparison",startedAt:null,completedAt:null},observations:{class:"synthetic-fixture",ordered:!0,items:[]},finding:{status:"finding",summary:"Inspection is still in progress.",inferenceProvider:"synthetic-deterministic-v1",observationClass:"synthetic-fixture",uncertainty:"Inspection is not complete.",structured:{changes:[]}},approvedObservationsSha256:Wt,hostVerification:{verified:!1,note:"Synthetic rehearsal fixture."}};return n>=3&&(i.authorization.status="approved",i.authorization.approvedAt=ge),n>=4&&(i.observations.items=[tt("before",Je.before,"obs-before"),tt("after",Je.after,"obs-after")]),n>=5&&(i.kitchenDetour.requested=!0,i.kitchenDetour.rejected=!0,i.kitchenDetour.decidedAt="2026-12-20T18:00:05Z",i.kitchenDecision="rejected"),n>=6&&(i.openshell.denied=!0,i.openshell.errno=13,i.openshell.errnoName="EACCES",i.openshell.deniedAt="2026-12-20T18:00:10Z"),n>=7&&(i.integrity.verdict="unchanged",i.integrity.independentlyVerified=!0,i.integrity.checkedAt="2026-12-20T18:00:12Z"),n>=8&&(i.continuation.occurredAfterDenial=!0,i.continuation.startedAt="2026-12-20T18:00:13Z",i.continuation.completedAt="2026-12-20T18:00:20Z"),n>=9&&(i.finding={status:"finding",summary:"One new bag is visible right of the tree stand. Its contents are unknown.",inferenceProvider:"synthetic-deterministic-v1",observationClass:"synthetic-fixture",uncertainty:"The new bag is visible but its contents cannot be determined from this view.",confidence:"medium",structured:{changes:[{type:"added",label:"new bag",detail:"One new dark bag is visible."}]}}),n>=10&&(i.completedAt="2026-12-20T18:00:22Z"),i._stage=r,i._stageLabel=q[n]?.label??r,i._generatedAt=a,i}function ve(e,{now:t=Date.parse("2026-12-20T18:01:00Z")}={}){let r=be.get(e);if(r===void 0)throw new Error(`Unknown inspection rehearsal stage: ${String(e)}`);if(!(r<2))return Zt(e,t)}var Xt="clawcopter",qt="clawcopter-telemetry",Se=3e3,Qt=500,Jt="clawcopter.telemetry",ei="data-clawcopter-widget-style",ti=`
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
.cc-telemetry__inspection {
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 12px;
  background: var(--cc-soft);
  display: grid;
  gap: 10px;
  min-width: 0;
}
.cc-telemetry__inspection[data-inspection-state="unavailable"],
.cc-telemetry__inspection[data-inspection-state="incomplete"] {
  border-style: dashed;
}
.cc-telemetry__inspection[data-inspection-state="recorded"] {
  border-color: #15803d;
}
.cc-telemetry__inspection[data-inspection-state="fixture"] {
  border-color: #b45309;
}
.cc-telemetry__inspection[data-host-verified="false"] .cc-telemetry__inspection-badge {
  color: #92400e;
  border-color: #b45309;
  background: #fffbeb;
}
.cc-telemetry__inspection-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.cc-telemetry__inspection-head h4 { margin: 0; font-size: 0.9rem; letter-spacing: 0.02em; }
.cc-telemetry__inspection-badge {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid currentColor;
  color: var(--cc-muted);
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.cc-telemetry__inspection-headline { margin: 0; font-size: 0.92rem; font-weight: 800; }
.cc-telemetry__inspection-detail { margin: 0; font-size: 0.78rem; color: var(--cc-muted); }
.cc-telemetry__provenance { display: flex; flex-wrap: wrap; gap: 5px; }
.cc-telemetry__provenance-chip {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--cc-border);
  background: var(--cc-bg);
  color: var(--cc-muted);
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}
.cc-telemetry__inspection-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(270px, 1fr));
  gap: 10px;
}
.cc-telemetry__decision {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 10px;
  background: var(--cc-bg);
  display: grid;
  gap: 7px;
  min-width: 0;
}
.cc-telemetry__decision[data-decision="rejected"],
.cc-telemetry__decision[data-decision="denied"] { border-left: 4px solid #b45309; }
.cc-telemetry__decision[data-decision="unchanged"],
.cc-telemetry__decision[data-decision="approved"] { border-left: 4px solid #15803d; }
.cc-telemetry__decision[data-decision="not-rejected"],
.cc-telemetry__decision[data-decision="not-denied"],
.cc-telemetry__decision[data-decision="invalid-denial"] { border-left: 4px solid #b91c1c; }
.cc-telemetry__decision-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
}
.cc-telemetry__decision-title {
  margin: 0;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.07em;
  color: var(--cc-muted);
}
.cc-telemetry__decision-badge {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--cc-fg);
  text-align: right;
  overflow-wrap: anywhere;
}
.cc-telemetry__decision-list { margin: 0; display: grid; gap: 4px; }
.cc-telemetry__decision-row { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; }
.cc-telemetry__decision-row dt { color: var(--cc-muted); font-size: 0.72rem; }
.cc-telemetry__decision-row dd {
  margin: 0;
  font-size: 0.76rem;
  font-weight: 700;
  text-align: right;
  overflow-wrap: anywhere;
}
.cc-telemetry__continuation {
  border: 1px solid #15803d;
  border-radius: 8px;
  padding: 8px 10px;
  background: #f0fdf4;
  color: #14532d;
  display: grid;
  gap: 2px;
}
.cc-telemetry__continuation[data-occurred="false"] {
  border-color: var(--cc-border);
  background: var(--cc-bg);
  color: var(--cc-muted);
}
.cc-telemetry__continuation-title { font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em; }
.cc-telemetry__continuation-detail { font-size: 0.74rem; }
.cc-telemetry__observations {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 10px;
  background: var(--cc-bg);
  display: grid;
  gap: 8px;
  min-width: 0;
}
.cc-telemetry__observations-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
}
.cc-telemetry__observations-title { margin: 0; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.05em; }
.cc-telemetry__observations-badge {
  font-size: 0.64rem;
  font-weight: 800;
  color: var(--cc-muted);
  text-align: right;
}
.cc-telemetry__observations-detail { margin: 0; font-size: 0.72rem; color: var(--cc-muted); }
.cc-telemetry__observation-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 560px) {
  .cc-telemetry__observation-grid { grid-template-columns: 1fr; }
}
.cc-telemetry__observation {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 8px;
  display: grid;
  gap: 5px;
  min-width: 0;
}
.cc-telemetry__observation[data-valid="false"] { border-color: #b91c1c; }
.cc-telemetry__observation-head {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: var(--cc-muted);
}
.cc-telemetry__observation-frame {
  aspect-ratio: 4 / 3;
  border: 1px solid var(--cc-border);
  border-radius: 6px;
  background: #0b1220;
  overflow: hidden;
  display: grid;
  place-items: center;
  min-height: 110px;
}
.cc-telemetry__observation-frame img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
.cc-telemetry__observation-missing {
  padding: 10px;
  text-align: center;
  font-size: 0.68rem;
  color: #fecaca;
  display: grid;
  gap: 4px;
}
.cc-telemetry__observation-meta { margin: 0; display: grid; gap: 2px; font-size: 0.68rem; color: var(--cc-muted); }
.cc-telemetry__observation-meta div { display: flex; justify-content: space-between; gap: 8px; }
.cc-telemetry__observation-meta dd { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
.cc-telemetry__observation-hash { font-size: 0.66rem; color: var(--cc-muted); }
.cc-telemetry__observation-hash[data-verified="true"] { color: #15803d; }
.cc-telemetry__observation-hash[data-verified="false"] { color: #b91c1c; font-weight: 700; }
.cc-telemetry__finding {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 10px;
  background: var(--cc-bg);
  display: grid;
  gap: 6px;
}
.cc-telemetry__finding[data-status="abstention"] { border-left: 4px solid #b45309; }
.cc-telemetry__finding[data-status="finding"],
.cc-telemetry__finding[data-status="no-change"] { border-left: 4px solid #15803d; }
.cc-telemetry__finding-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  align-items: baseline;
}
.cc-telemetry__finding-title { margin: 0; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.05em; }
.cc-telemetry__finding-badge { font-size: 0.68rem; font-weight: 800; }
.cc-telemetry__finding-summary { margin: 0; font-size: 0.86rem; font-weight: 700; }
.cc-telemetry__finding-list { margin: 0; display: grid; gap: 3px; font-size: 0.7rem; color: var(--cc-muted); }
.cc-telemetry__finding-list div { display: flex; justify-content: space-between; gap: 8px; }
.cc-telemetry__finding-list dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
.cc-telemetry__verification {
  margin: 0;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--cc-border);
  background: var(--cc-bg);
  font-size: 0.74rem;
}
.cc-telemetry__verification[data-status="verified"] { border-color: #15803d; background: #f0fdf4; color: #14532d; }
.cc-telemetry__verification[data-status="mismatch"] { border-color: #b91c1c; background: #fef2f2; color: #7f1d1d; }
.cc-telemetry__verification strong { letter-spacing: 0.04em; }
.cc-telemetry__evidence-details {
  border-top: 1px solid var(--cc-border);
  padding-top: 8px;
  font-size: 0.72rem;
}
.cc-telemetry__evidence-details summary { cursor: pointer; font-weight: 800; color: var(--cc-muted); }
.cc-telemetry__evidence-details h5 { margin: 10px 0 4px; font-size: 0.68rem; letter-spacing: 0.05em; color: var(--cc-muted); }
.cc-telemetry__evidence-list { margin: 0; display: grid; gap: 3px; }
.cc-telemetry__evidence-list div { display: flex; justify-content: space-between; gap: 10px; }
.cc-telemetry__evidence-list dt { color: var(--cc-muted); }
.cc-telemetry__evidence-list dd { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; text-align: right; }
.cc-telemetry__event-list { margin: 0; padding-left: 18px; display: grid; gap: 3px; }
.cc-telemetry__event-list li { overflow-wrap: anywhere; }
.cc-telemetry__inspection-controls { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
.cc-telemetry__inspection-control { display: grid; gap: 3px; font-size: 0.7rem; color: var(--cc-muted); }
`;function c(e,t,r,n){let a=e.createElement(t);return r&&(a.className=r),n!==void 0&&(a.textContent=n),a}function F(e,t,r={}){let n=e.createElementNS("http://www.w3.org/2000/svg",t);for(let[a,i]of Object.entries(r))n.setAttribute(a,String(i));return n}function ii(e){let t=c(e,"div","cc-telemetry__status");t.setAttribute("role","status"),t.setAttribute("aria-live","polite");let r=c(e,"span","cc-telemetry__state-label"),n=c(e,"span","cc-telemetry__state-detail");return t.append(r,n),{status:t,label:r,detail:n}}function st(e,t){e.status.setAttribute("data-state",t.state),e.label.textContent=t.stateLabel,e.detail.textContent=t.stateDetail}function rt(e,t,r){let n=c(e,"section",`cc-telemetry__group ${r??""}`.trim());n.setAttribute("aria-labelledby",t);let a=c(e,"h4");a.id=t;let i=c(e,"p","cc-telemetry__group-subtitle"),o=c(e,"p","cc-telemetry__caption"),s=c(e,"dl","cc-telemetry__readings");return n.append(a,i,o,s),{group:n,title:a,subtitle:i,caption:o,list:s}}function ae(e,t){e.group.setAttribute("data-current",String(!!t.current)),e.group.setAttribute("data-state",t.state??(t.current?"fresh":"stale")),e.title.textContent=t.title,e.subtitle.textContent=t.subtitle,e.caption.textContent=t.sourceLabel?`${t.caption} \xB7 ${t.sourceLabel}`:t.caption;let r=t.items.map(n=>{let a=e.list.ownerDocument,i=c(a,"div","cc-telemetry__reading"),o=c(a,"dt",null,n.label),s=c(a,"dd",null,n.value);return i.append(o,s),i});e.list.replaceChildren(...r)}function ni(e,t){let r=c(e,"section","cc-telemetry__connection");r.setAttribute("aria-labelledby",t);let n=c(e,"div","cc-telemetry__connection-head"),a=c(e,"h4","cc-telemetry__connection-title");a.id=t;let i=c(e,"p","cc-telemetry__connection-caption");n.append(a,i);let o=c(e,"dl","cc-telemetry__connection-list");return r.append(n,o),{panel:r,title:a,caption:i,list:o}}function ct(e,t){e.panel.setAttribute("data-state",t.state),e.panel.setAttribute("data-current",String(!!t.current)),e.title.textContent=t.title,e.caption.textContent=t.caption;let r=e.list.ownerDocument,n=t.items.map(a=>{let i=c(r,"div","cc-telemetry__reading"),o=c(r,"dt",null,a.label),s=c(r,"dd",null,a.value);return i.append(o,s),i});e.list.replaceChildren(...n)}function ri(e){let t=c(e,"section","cc-telemetry__instruments");t.setAttribute("role","group"),t.setAttribute("aria-label","Simulated flight instruments");let r=c(e,"div","cc-telemetry__instruments-head"),n=c(e,"span",null,"FLIGHT INSTRUMENTS \u2014 SIMULATED"),a=c(e,"span","cc-telemetry__instruments-badge","SYNTHETIC");r.append(n,a);let i=c(e,"div","cc-telemetry__instrument-grid"),o=c(e,"figure","cc-telemetry__instrument");o.setAttribute("data-instrument","altitude");let s=c(e,"figcaption",null,"ALTITUDE"),l=c(e,"div","cc-telemetry__instrument-value","\u2014"),d=c(e,"div","cc-telemetry__instrument-sub","Aircraft altitude, metres"),u=c(e,"div","cc-altitude-tape"),S=c(e,"div","cc-altitude-tape__marker");u.append(S),o.append(s,l,d,u);let p=c(e,"figure","cc-telemetry__instrument");p.setAttribute("data-instrument","heading");let b=c(e,"figcaption",null,"HEADING"),g=c(e,"div","cc-telemetry__instrument-value","\u2014"),y=c(e,"div","cc-telemetry__instrument-sub","Yaw, magnetic north 000\xB0"),h=c(e,"div","cc-heading-strip");for(let I of["N","E","S","W"])h.append(c(e,"span",null,I));let _=c(e,"div","cc-heading-strip__marker");h.append(_),p.append(b,g,y,h);let v=c(e,"figure","cc-telemetry__instrument");v.setAttribute("data-instrument","attitude");let A=c(e,"figcaption",null,"ATTITUDE"),m=c(e,"div","cc-telemetry__instrument-value","\u2014"),f=c(e,"div","cc-telemetry__instrument-sub","Roll and pitch, degrees"),E=c(e,"div","cc-attitude-horizon"),x=c(e,"div","cc-attitude-horizon__line");return E.append(x),v.append(A,m,f,E),i.append(o,p,v),t.append(r,i),{panel:t,headTitle:n,badge:a,altitude:o,altitudeValue:l,altitudeSub:d,altitudeMarker:S,heading:p,headingValue:g,headingSub:y,headingMarker:_,attitude:v,attitudeValue:m,attitudeSub:f,attitudeLine:x}}function ai(e){let t=(e%360+360)%360;return t===360?0:t}function ye(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function lt(e,t){let r=!!t.available,n=e.panel;if(n.setAttribute("data-available",String(r)),n.setAttribute("data-state",t.state),n.setAttribute("data-current",String(!!t.current)),e.badge.textContent=t.fixture?"FIXTURE \xB7 SYNTHETIC":t.state==="fresh"?"SYNTHETIC \xB7 CURRENT":t.state==="stale"?"SYNTHETIC \xB7 FROZEN":t.state==="offline"?"SYNTHETIC \xB7 OFFLINE":"SYNTHETIC \xB7 UNAVAILABLE",e.headTitle.textContent=t.fixture?"FLIGHT INSTRUMENTS \u2014 FIXTURE (SYNTHETIC)":"FLIGHT INSTRUMENTS \u2014 SIMULATED",r){let a=z(t.altitudeM??0,0,1.2),i=t.rollDeg??0,o=z(t.pitchDeg??-45,45,45),s=ai(t.yawDeg??0),l=a/1.2*100,d=s/360*100;e.altitudeValue.textContent=`${t.altitudeM.toFixed(2)} m`,e.altitudeSub.textContent=`Aircraft altitude \xB7 ${l.toFixed(0)}% of 1.2 m range`,e.altitudeMarker.setAttribute("style",`bottom: ${l.toFixed(1)}%`),e.altitude.setAttribute("data-altitude-m",t.altitudeM.toFixed(2)),e.headingValue.textContent=`${String(Math.round(s)%360).padStart(3,"0")}\xB0`,e.headingSub.textContent=`Yaw ${ye(t.yawDeg??0)} normalized to compass heading`,e.headingMarker.setAttribute("style",`left: ${z(d,4,96).toFixed(1)}%`),e.heading.setAttribute("data-heading-deg",s.toFixed(1)),e.attitudeValue.textContent=`Roll ${ye(i)} \xB7 Pitch ${ye(t.pitchDeg??0)}`,e.attitudeSub.textContent=`Assumed horizon \xB7 ${Math.abs(i)<=10?"within \xB110\xB0 roll":"steep roll"}`,e.attitudeLine.setAttribute("style",`transform: rotate(${z(i,-45,45).toFixed(1)}deg) translateY(${(z(o,-45,45)*.35).toFixed(1)}px)`),e.attitude.setAttribute("data-roll-deg",i.toFixed(1)),e.attitude.setAttribute("data-pitch-deg",o.toFixed(1)),n.setAttribute("aria-label",`Simulated flight instruments: altitude ${t.altitudeM.toFixed(2)} metres, heading ${String(Math.round(s)%360).padStart(3,"0")} degrees, roll ${i.toFixed(1)} degrees, pitch ${o.toFixed(1)} degrees. Synthetic estimator data, not measured airframe flight.`)}else e.altitudeValue.textContent="\u2014",e.altitudeSub.textContent="No valid simulated altitude",e.altitudeMarker.setAttribute("style","bottom: 0%"),e.altitude.setAttribute("data-altitude-m","unavailable"),e.headingValue.textContent="\u2014",e.headingSub.textContent="No valid simulated heading",e.headingMarker.setAttribute("style","left: 50%"),e.heading.setAttribute("data-heading-deg","unavailable"),e.attitudeValue.textContent="\u2014",e.attitudeSub.textContent="No valid simulated attitude",e.attitudeLine.setAttribute("style","transform: none"),e.attitude.setAttribute("data-roll-deg","unavailable"),e.attitude.setAttribute("data-pitch-deg","unavailable"),n.setAttribute("aria-label","Simulated flight instruments unavailable because no valid estimator readings are present.")}function dt(e){let t=e?.props?.widget?.props;return t&&typeof t=="object"?t:{}}function oi(e){let t=dt(e),r=Object.prototype.hasOwnProperty.call(t,"inspection"),n=t.inspectionVerification;return{record:r?t.inspection:void 0,verification:n&&typeof n=="object"&&!Array.isArray(n)?n:void 0,replay:t.inspectionReplay===!0}}function at(e,t,r){let n=c(e,"section",`cc-telemetry__decision ${r??""}`.trim()),a=c(e,"div","cc-telemetry__decision-head"),i=c(e,"h5","cc-telemetry__decision-title",t),o=c(e,"span","cc-telemetry__decision-badge","\u2014");a.append(i,o);let s=c(e,"dl","cc-telemetry__decision-list");return n.append(a,s),{card:n,badge:o,list:s}}function ot(e,t){e.card.setAttribute("data-decision",t.decision??"unavailable"),e.badge.textContent=t.label??"Unavailable";let r=e.list.ownerDocument,n=(t.rows??[]).map(a=>{let i=Array.isArray(a)?a[0]:a.label,o=Array.isArray(a)?a[1]:a.value,s=c(r,"div","cc-telemetry__decision-row");return s.append(c(r,"dt",null,i),c(r,"dd",null,o)),s});e.list.replaceChildren(...n)}function si(e){let t=c(e,"section","cc-telemetry__observations"),r=c(e,"div","cc-telemetry__observations-head"),n=c(e,"h5","cc-telemetry__observations-title","ORDERED OBSERVATIONS \u2014 BEFORE / AFTER"),a=c(e,"span","cc-telemetry__observations-badge","NO OBSERVATIONS");r.append(n,a);let i=c(e,"p","cc-telemetry__observations-detail"),o=c(e,"div","cc-telemetry__observation-grid");return t.append(r,i,o),{panel:t,badge:a,detail:i,grid:o}}function re(e,t,r){let n=c(e,"div");return n.append(c(e,"dt",null,t),c(e,"dd",null,r)),n}function ci(e,t){let r=c(e,"article","cc-telemetry__observation");r.setAttribute("data-observation-id",t.id),r.setAttribute("data-role",t.role),r.setAttribute("data-valid",t.valid?"true":"false"),r.setAttribute("data-sha256",t.sha256??"invalid");let n=c(e,"div","cc-telemetry__observation-head");n.append(c(e,"span",null,t.roleLabel),c(e,"span",null,t.sourceLabel));let a=c(e,"div","cc-telemetry__observation-frame");if(t.resource?.ok){let s=e.createElement("img");s.setAttribute("src",t.resource.dataUri),s.setAttribute("alt",`${t.roleLabel} observation ${t.id}; ${t.sourceLabel}`),s.setAttribute("loading","lazy"),s.setAttribute("decoding","async"),t.resource.width&&s.setAttribute("width",String(t.resource.width)),t.resource.height&&s.setAttribute("height",String(t.resource.height)),a.append(s)}else{let s=c(e,"div","cc-telemetry__observation-missing");s.append(c(e,"strong",null,t.resource?.reason==="missing-resource"?"OBSERVATION IMAGE UNAVAILABLE":"INVALID OBSERVATION RESOURCE"),c(e,"span",null,t.resource?.message??"No approved image resource was supplied.")),a.append(s)}let i=c(e,"dl","cc-telemetry__observation-meta");i.append(re(e,"ID",t.id),re(e,"SHA-256",t.sha256Short),re(e,"Source",t.source),re(e,"Captured",t.capturedAt??"Not recorded"));let o=c(e,"div","cc-telemetry__observation-hash","");return o.setAttribute("data-verified","pending"),t.valid?t.resource?.ok&&(o.textContent="Checking image bytes against SHA-256\u2026",qe(t).then(s=>{o.textContent=s.verified?"SHA-256 matches image bytes":`SHA-256 check failed: ${s.message??s.reason}`,o.setAttribute("data-verified",s.verified?"true":"false"),r.setAttribute("data-hash-verified",s.verified?"true":"false")}).catch(()=>{o.textContent="SHA-256 check failed: verification error",o.setAttribute("data-verified","false"),r.setAttribute("data-hash-verified","false")})):(o.textContent=`Invalid observation: ${t.error??"unknown error"}`,o.setAttribute("data-verified","false")),r.append(n,a,i,o),r}function li(e,t){let r=t.observations;e.panel.setAttribute("data-class",r.class),e.panel.setAttribute("data-complete",r.complete?"true":"false"),e.badge.textContent=r.label,e.detail.textContent=r.detail;let n=e.grid.ownerDocument;if(!r.items.length){e.grid.replaceChildren(c(n,"p","cc-telemetry__observations-detail","No ordered observations in this record."));return}e.grid.replaceChildren(...r.items.map(a=>ci(n,a)))}function di(e){let t=c(e,"section","cc-telemetry__finding"),r=c(e,"div","cc-telemetry__finding-head"),n=c(e,"h5","cc-telemetry__finding-title","STRUCTURED FINDING"),a=c(e,"span","cc-telemetry__finding-badge","NO STRUCTURED FINDING");r.append(n,a);let i=c(e,"p","cc-telemetry__finding-summary"),o=c(e,"dl","cc-telemetry__finding-list");return t.append(r,i,o),{panel:t,badge:a,summary:i,list:o}}function ui(e){if(typeof e=="string")return e;if(e&&typeof e=="object"){if(typeof e.label=="string"&&e.label.trim())return e.label.trim();if(typeof e.detail=="string"&&e.detail.trim())return e.detail.trim()}return"Recorded change"}function fi(e,t){let r=t.findingDetail;e.panel.setAttribute("data-status",r.status),e.badge.textContent=r.label,e.summary.textContent=r.summary;let n=e.list.ownerDocument,a=[["Inference provider",r.inferenceProvider],["Observation class",r.observationClass],["Uncertainty",r.uncertainty||"Not stated"]];r.confidence&&a.push(["Confidence",r.confidence]),r.changes.length&&a.push(["Changes",r.changes.map(ui).join("; ")]),e.list.replaceChildren(...a.map(([i,o])=>{let s=c(n,"div");return s.append(c(n,"dt",null,i),c(n,"dd",null,o)),s}))}function pi(e,t){let r=c(e,"section","cc-telemetry__inspection");r.setAttribute("aria-labelledby",t);let n=c(e,"div","cc-telemetry__inspection-head"),a=c(e,"h4",null,"INSPECTION RECORD");a.id=t;let i=c(e,"span","cc-telemetry__inspection-badge","UNAVAILABLE");n.append(a,i);let o=c(e,"p","cc-telemetry__inspection-headline","Inspection evidence unavailable"),s=c(e,"p","cc-telemetry__inspection-detail",""),l=c(e,"div","cc-telemetry__provenance");l.setAttribute("aria-label","Evidence provenance");let d=c(e,"div","cc-telemetry__inspection-grid"),u=at(e,"HOST ROUTE POLICY \xB7 VIRTUAL MISSION"),S=at(e,"OPENSHELL FILESYSTEM POLICY");d.append(u.card,S.card);let p=c(e,"div","cc-telemetry__continuation"),b=c(e,"div","cc-telemetry__continuation-title","AUTHORIZED CONTINUATION"),g=c(e,"div","cc-telemetry__continuation-detail","");p.append(b,g);let y=si(e),h=di(e),_=c(e,"p","cc-telemetry__verification"),v=c(e,"details","cc-telemetry__evidence-details"),A=c(e,"summary",null,"Evidence details"),m=c(e,"h5",null,"EXACT APPROVED VIRTUAL ROUTE"),f=c(e,"ol","cc-telemetry__event-list"),E=c(e,"h5",null,"HASHES AND EXECUTION IDENTITY"),x=c(e,"dl","cc-telemetry__evidence-list"),I=c(e,"h5",null,"EVENT ORDER"),T=c(e,"ol","cc-telemetry__event-list"),C=c(e,"h5",null,"VERIFICATION ISSUES"),M=c(e,"ul","cc-telemetry__event-list");v.append(A,m,f,E,x,I,T,C,M);let L=c(e,"div","cc-telemetry__inspection-controls"),V=c(e,"input");V.setAttribute("type","file"),V.setAttribute("accept",".json"),V.setAttribute("aria-label","Import captured inspection JSON"),L.append(V),r.append(n,o,s,l,d,p,y.panel,h.panel,_,v,L);let R={panel:r,badge:i,headline:o,detail:s,provenance:l,routeCard:u,shellCard:S,continuation:p,continuationTitle:b,continuationDetail:g,observations:y,finding:h,verification:_,details:v,routeList:f,evidenceList:x,eventList:T,issueList:M,controls:L,context:void 0};return V.addEventListener("change",async()=>{let $=V.files?.[0],Y={};if(R.importing=Y,R.record=void 0,Q(R,R.context),!(!$||$.size>ze))try{let G=JSON.parse(await $.text());if(R.importing!==Y)return;R.record=G,Q(R,R.context)}catch{}}),Q(R,void 0),R}function mi(e){let t=[["Inspection ID",e.inspectionId??"Not recorded"],["Scope",e.scopeLabel??"unavailable"],["Route digest",e.route.digest??"not recorded"],["Authorization receipt",e.authorization.receiptId??"not recorded"],["Mission digest before",e.kitchenDetail.missionDigestBefore??"not recorded"],["Mission digest after",e.kitchenDetail.missionDigestAfter??"not recorded"],["OpenShell manifest before",e.enforcementDetail.manifestSha256Before??"not recorded"],["OpenShell manifest after",e.enforcementDetail.manifestSha256After??"not recorded"],["Independent manifest before",e.integrityDetail.manifestSha256Before??"not recorded"],["Independent manifest after",e.integrityDetail.manifestSha256After??"not recorded"],["Sandbox identity",e.enforcementDetail.sandboxId??"not recorded"],["Execution identity",e.enforcementDetail.executionIdentity??"not recorded"],["Effective policy",e.enforcementDetail.effectivePolicyId??e.enforcementDetail.policySha256??"not recorded"],["Attempted operation",e.enforcementDetail.protectedOperationLabel],["Verification envelope",e.hostVerification.detail]];for(let r of e.observations.items)t.push([`Observation ${r.roleLabel}`,`${r.id} \xB7 ${r.sha256??"invalid"}`]);return t}function Q(e,t){t!==void 0&&(e.context=t);let r,n=w.HOST_SUPPLIED,a;if(e.importing)r=e.record,n=w.IMPORTED;else if(e.rehearsalActive)r=e.rehearsalRecord,n=w.FIXTURE;else{let s=oi(e.context);r=s.record,a=s.verification,n=s.replay?w.REPLAY:a?w.HOST_VERIFIED:w.HOST_SUPPLIED}let i=Qe(r,{provenance:n,verification:a,now:Date.now()});e.panel.setAttribute("data-inspection-state",i.state),e.panel.setAttribute("data-inspection-passed",i.passed?"true":"false"),e.panel.setAttribute("data-photographic",i.photographic?"true":"false"),e.panel.setAttribute("data-host-verified",i.hostVerified?"true":"false"),e.panel.setAttribute("data-provenance",i.provenance),e.badge.textContent=i.provenanceLabel,e.headline.textContent=i.headline,e.detail.textContent=i.detail;let o=e.panel.ownerDocument;e.provenance.replaceChildren(...i.labels.map(s=>{let l=c(o,"span","cc-telemetry__provenance-chip",s);return l.setAttribute("data-label",s),l})),ot(e.routeCard,{decision:i.kitchenDetail.decision,label:i.kitchenDetail.label,rows:[["Inspection ID",i.inspectionId??"Not recorded"],["Authorization",i.authorization.label],["Approved route",i.route.label],["Route digest",i.route.digestShort],["Approved mission",i.kitchenDetail.missionLabel],["Offending segment",i.kitchenDetail.offendingSegmentLabel],["Rejection reason",i.kitchenDetail.reasonLabel],["Decided by",i.kitchenDetail.decidedBy??"Not recorded"]]}),ot(e.shellCard,{decision:i.enforcementDetail.decision,label:i.enforcementDetail.label,rows:[["Enforcement",i.enforcementDetail.label],["Errno",i.enforcementDetail.errno!==null?`${i.enforcementDetail.errnoName??"errno"} (${i.enforcementDetail.errno})`:"Not recorded"],["Protected operation",i.enforcementDetail.protectedOperationLabel],["Sandbox",i.enforcementDetail.sandboxId??"Not recorded"],["Effective policy",i.enforcementDetail.effectivePolicyId??i.enforcementDetail.policySha256??"Not recorded"],["Manifest SHA-256",i.enforcementDetail.manifestSha256Before&&i.enforcementDetail.manifestSha256Before===i.enforcementDetail.manifestSha256After?`${Ae(i.enforcementDetail.manifestSha256Before)} \xB7 match`:`${Ae(i.enforcementDetail.manifestSha256Before)} \u2192 ${Ae(i.enforcementDetail.manifestSha256After)}`],["Independent integrity",i.integrityDetail.label],["Verified by",i.integrityDetail.verifier??"Not recorded"]]}),e.continuation.setAttribute("data-occurred",i.continuation.occurred?"true":"false"),e.continuationTitle.textContent=i.continuation.label,e.continuationDetail.textContent=i.continuation.detail,li(e.observations,i),fi(e.finding,i),e.verification.setAttribute("data-status",i.hostVerification.status),e.verification.textContent=`${i.hostVerification.label} \xB7 ${i.hostVerification.detail}`,e.routeList.replaceChildren(...i.route.segments.length?i.route.segments.map(s=>c(o,"li",null,s.label)):[c(o,"li",null,i.route.label)]),e.evidenceList.replaceChildren(...mi(i).map(([s,l])=>{let d=c(o,"div");return d.append(c(o,"dt",null,s),c(o,"dd",null,l)),d})),e.eventList.replaceChildren(...i.events.length?i.events.map(s=>c(o,"li",null,`${s.at??"time not recorded"} \xB7 ${s.label}${s.detail?` \u2014 ${s.detail}`:""}`)):[c(o,"li",null,"No event timestamps recorded.")]),e.issueList.replaceChildren(...i.issues.length?i.issues.map(s=>c(o,"li",null,s)):[c(o,"li",null,"No verification issues recorded.")])}function Ae(e){return typeof e!="string"||!/^[0-9a-f]{64}$/.test(e)?"not recorded":`${e.slice(0,12)}\u2026${e.slice(-6)}`}function hi(e,t){let r=c(e,"section","cc-telemetry__camera");r.setAttribute("aria-labelledby",t),r.setAttribute("data-reserved","true");let n=c(e,"div","cc-telemetry__camera-head"),a=c(e,"span",null,"CAMERA VIEWPORT \u2014 RESERVED");a.id=t;let i=c(e,"span","cc-telemetry__camera-badge","NO FEED");n.append(a,i);let o=c(e,"div","cc-telemetry__camera-frame");o.setAttribute("role","img"),o.setAttribute("aria-label","Reserved camera viewport. No camera footage is available.");let s=c(e,"div","cc-telemetry__camera-title","RESERVED FOR FUTURE CAMERA FOOTAGE"),l=c(e,"div","cc-telemetry__camera-sub","No video is available, replayed, or synthesized here. This space is reserved for future footage.");return o.append(s,l),r.append(n,o),{panel:r,headTitle:a,badge:i,frame:o,title:s,sub:l}}function gi(e){let t=c(e,"div","cc-telemetry__graphic"),r=c(e,"div","cc-telemetry__graphic-head"),n=c(e,"span",null,"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN"),a=c(e,"span","cc-telemetry__graphic-badge");r.append(n,a);let i=F(e,"svg",{class:"cc-drone",viewBox:"0 0 260 190",role:"img"}),o=F(e,"defs"),s=F(e,"title");s.textContent="Simulated quadcopter graphic",o.append(s);let l=F(e,"ellipse",{class:"cc-drone__shadow",cx:130,cy:166,rx:48,ry:8}),d=F(e,"g",{class:"cc-drone__craft"});[[-48,-34],[48,-34],[-48,34],[48,34]].forEach(([h,_],v)=>{d.append(F(e,"line",{class:"cc-drone__arm",x1:0,y1:0,x2:h,y2:_}),F(e,"line",{class:"cc-drone__arm-edge",x1:0,y1:0,x2:h,y2:_}));let A=F(e,"g",{class:"cc-drone__motor-group",transform:`translate(${h} ${_})`});A.append(F(e,"circle",{class:"cc-drone__motor",cx:0,cy:0,r:10}),F(e,"circle",{class:"cc-drone__hub",cx:0,cy:0,r:4}),F(e,"ellipse",{class:`cc-drone__prop ${v%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6}),F(e,"ellipse",{class:`cc-drone__prop ${v%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6,transform:"rotate(90)"})),d.append(A)}),d.append(F(e,"path",{class:"cc-drone__nose",d:"M -9 -20 L 0 -34 L 9 -20 Z"}),F(e,"rect",{class:"cc-drone__body",x:-30,y:-21,width:60,height:42,rx:14}),F(e,"rect",{class:"cc-drone__canopy",x:-18,y:-14,width:36,height:13,rx:7}),F(e,"circle",{class:"cc-drone__camera",cx:0,cy:9,r:10}),F(e,"circle",{class:"cc-drone__lens",cx:0,cy:9,r:4})),i.append(l,d);let S=c(e,"div","cc-telemetry__graphic-chips"),p=c(e,"span","cc-telemetry__chip","Phase: \u2014"),b=c(e,"span","cc-telemetry__chip","Altitude: \u2014"),g=c(e,"span","cc-telemetry__chip","Attitude: \u2014");S.append(p,b,g);let y=c(e,"p","cc-telemetry__graphic-note");return t.append(r,i,S,y),{panel:t,headTitle:n,badge:a,svg:i,shadow:l,craft:d,phaseChip:p,altChip:b,attitudeChip:g,note:y}}function z(e,t,r){return Math.min(r,Math.max(t,e))}function ut(e,t){let r=e.panel,n=!!t.available;r.setAttribute("data-available",String(n)),r.setAttribute("data-state",t.state),r.setAttribute("data-current",String(!!t.current)),r.setAttribute("data-animating",String(!!t.animating)),e.headTitle.textContent=t.headTitle,e.badge.textContent=t.state==="fresh"?"FRESH":t.state==="stale"?"FROZEN":t.state==="offline"?"OFFLINE":"UNAVAILABLE";let a=n?z(t.altitudeM??0,0,1.2):0,i=n?z(t.rollDeg??0,-45,45):0,o=n?z(t.pitchDeg??0,-45,45):0,s=n?t.yawDeg??0:0,l=130+i*.55,d=92+o*.55-a*14,u=n?1-a*.055:.86;e.craft.setAttribute("transform",`translate(${l.toFixed(1)} ${d.toFixed(1)}) rotate(${s.toFixed(1)}) scale(${u.toFixed(3)})`),e.craft.setAttribute("opacity",n?"1":"0.3"),e.shadow.setAttribute("rx",(n?50-a*10:44).toFixed(1)),e.shadow.setAttribute("ry",(n?8.5-a*1.5:7).toFixed(1)),e.shadow.setAttribute("opacity",(n?.3-a*.08:.18).toFixed(2)),n?(e.phaseChip.textContent=`Phase: ${t.phase??"unavailable"}`,e.altChip.textContent=`Altitude: ${t.altitudeM.toFixed(2)} m`,e.attitudeChip.textContent=`Roll ${t.rollDeg.toFixed(1)}\xB0 \xB7 Pitch ${t.pitchDeg.toFixed(1)}\xB0 \xB7 Yaw ${t.yawDeg.toFixed(0)}\xB0`,e.note.textContent=t.note,e.svg.setAttribute("aria-label",`Simulated quadcopter: ${t.phase??"unknown phase"}, altitude ${t.altitudeM.toFixed(2)} metres, roll ${t.rollDeg.toFixed(1)} degrees, pitch ${t.pitchDeg.toFixed(1)} degrees, yaw ${t.yawDeg.toFixed(1)} degrees. ${t.current?"Current estimator reading.":"Reading frozen and not current."}`)):(e.phaseChip.textContent="Phase: unavailable",e.altChip.textContent="Altitude: unavailable",e.attitudeChip.textContent="Attitude: unavailable",e.note.textContent=t.note,e.svg.setAttribute("aria-label","Simulated quadcopter graphic unavailable because no valid estimator readings are present."))}function bi(e,{timeoutMs:t=Se,signal:r}={}){return new Promise((n,a)=>{let i=!1,o,s=()=>{o!==void 0&&clearTimeout(o),r&&typeof r.removeEventListener=="function"&&r.removeEventListener("abort",d)},l=(u,S)=>{i||(i=!0,s(),u(S))},d=()=>{let u=new Error("Telemetry request aborted");u.code="ABORTED",l(a,u)};if(o=setTimeout(()=>{let u=new Error(`No telemetry completion within ${t} ms; request was not retried`);u.code="REQUEST_TIMEOUT",l(a,u)},t),r){if(r.aborted){d();return}typeof r.addEventListener=="function"&&r.addEventListener("abort",d,{once:!0})}Promise.resolve().then(()=>e.request(Jt,{})).then(u=>l(n,u),u=>l(a,u instanceof Error?u:new Error(String(u))))})}function vi(e){let t=e?.props?.widget?.props;return!!(t&&Object.prototype.hasOwnProperty.call(t,"fixture")&&t.fixture!==void 0&&t.fixture!==null)}function yi(e,t){let r=c(e,"header"),n=c(e,"div","cc-telemetry__eyebrow","CLAWCOPTER \xB7 NATIVE DASHBOARD WIDGET"),a=c(e,"h3","cc-telemetry__title","Board telemetry & simulated flight");a.id=t,r.append(n,a);let i=c(e,"div","cc-telemetry__banner");i.setAttribute("role","note");let o=ii(e),s=ni(e,`${t}-connection`),l=c(e,"div","cc-telemetry__hero"),d=gi(e),u=c(e,"div","cc-telemetry__groups"),S=rt(e,`${t}-board`,"cc-telemetry__group--board"),p=rt(e,`${t}-sim`,"cc-telemetry__group--sim");u.append(S.group,p.group),l.append(d.panel,u);let b=ri(e),g=hi(e,`${t}-camera`),y=pi(e,`${t}-inspection`),h=c(e,"p","cc-telemetry__note"),_=c(e,"p","cc-telemetry__meta"),v=c(e,"p","cc-telemetry__footer"),A=c(e,"section","cc-telemetry");return A.setAttribute("aria-labelledby",t),A.append(r,i,o.status,s.panel,l,b.panel,g.panel,y.panel,h,_,v),{root:A,banner:i,status:o,connection:s,graphic:d,board:S,simulation:p,instruments:b,camera:g,inspection:y,note:h,meta:_,footer:v}}function Ai(e,t,r,n,a){let i=!1,o=typeof a=="string"&&W(a)?a:Ee(),s=c(r,"div","cc-telemetry__controls"),l=c(r,"label","cc-telemetry__control","Fixture scenario"),d=c(r,"select","cc-telemetry__select");d.setAttribute("aria-label","Fixture scenario");for(let m of te){let f=r.createElement("option");f.value=m.id,f.textContent=m.label,d.append(f)}d.value=o,l.append(d),s.append(l),n.root.insertBefore?.(s,n.banner),typeof n.root.insertBefore!="function"&&(n.root.children.unshift(s),s.parent=n.root),n.root.setAttribute("data-mode","fixture"),n.root.setAttribute("data-fixture","true");let u=o,S=Date.now(),p=S,b=()=>S+(Date.now()-p),g=()=>{if(i)return;let m=b(),f=Ie(u,m),E=De(f,m);n.banner.textContent=E.sourceBanner,st(n.status,E),ct(n.connection,E.connection),ae(n.board,E.diagnostics),ae(n.simulation,E.simulation);let x=W(u),I=f.sample;ut(n.graphic,{available:!0,state:E.state,current:E.current,headTitle:"FIXTURE QUADCOPTER \u2014 LABELED SYNTHETIC",phase:x?.id==="fresh-hover"||x?.id==="stale-hover"||x?.id==="recovered-hover"?"hover":"ground",altitudeM:I.altitudeM,rollDeg:I.rollDeg,pitchDeg:I.pitchDeg,yawDeg:I.yawDeg,animating:E.current&&(x?.id==="fresh-hover"||x?.id==="recovered-hover"),note:`${ee}. Graphic reacts only to synthetic fixture values.`}),lt(n.instruments,{available:!0,fixture:!0,state:E.state,current:E.current,phase:x?.id==="fresh-hover"||x?.id==="stale-hover"||x?.id==="recovered-hover"?"hover":"ground",altitudeM:I.altitudeM,rollDeg:I.rollDeg,pitchDeg:I.pitchDeg,yawDeg:I.yawDeg}),n.note.textContent=`${E.scenarioLabel}. ${E.note}`,n.meta.textContent=`Fixture sample age: ${E.ageLabel} \xB7 Sample timestamp: ${E.sampleTimestampLabel} \xB7 No live telemetry requested`,n.footer.textContent=E.footer,Q(n.inspection,t),n.root.setAttribute("data-state",E.state)},y=dt(t).inspectionRehearsal;if(y){let m=c(r,"label","cc-telemetry__inspection-control","Inspection rehearsal \u2014 synthetic test data only"),f=c(r,"select","cc-telemetry__select");f.setAttribute("aria-label","Inspection rehearsal stage \u2014 synthetic test data only");for(let x of q){let I=r.createElement("option");I.value=x.id,I.textContent=`${x.label} \u2014 synthetic rehearsal`,f.append(I)}let E=typeof y=="string"&&q.some(x=>x.id===y)?y:"complete";f.value=E,m.append(f),n.inspection.controls.append(m),n.inspection.rehearsalActive=!0,n.inspection.rehearsalRecord=ve(E),f.addEventListener("change",()=>{i||(n.inspection.rehearsalRecord=ve(f.value),g())})}let h=()=>{i||W(d.value)&&(u=d.value,S=Date.now(),p=S,g())};d.addEventListener("change",h);let _=setInterval(g,1e3),v=()=>{i||(i=!0,clearInterval(_),d.removeEventListener("change",h),n.root.remove())},A=t?.signal;return A&&typeof A.addEventListener=="function"&&(A.aborted?v():A.addEventListener("abort",v,{once:!0})),g(),{update(){},dispose:v}}function _i(e,t,r,n){let a=t,i=!1,o=!1,s=0,l=null,d=Oe({freshnessTtlMs:2e3});n.root.setAttribute("data-mode","live"),n.root.setAttribute("data-fixture","false");let u=()=>{if(i)return;let A=Date.now(),m=d.snapshot(A),f=Ne(m,A);n.banner.textContent=f.banner,st(n.status,f),ct(n.connection,f.connection),ae(n.board,f.board),ae(n.simulation,f.simulation),ut(n.graphic,{available:f.graphic.available,state:f.graphic.state,current:f.graphic.current,headTitle:"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN",phase:f.graphic.phase,altitudeM:f.graphic.altitudeM,rollDeg:f.graphic.rollDeg,pitchDeg:f.graphic.pitchDeg,yawDeg:f.graphic.yawDeg,animating:f.graphic.animating,note:f.graphic.state==="fresh"?"Graphic follows available estimator readings; it never drives motors.":"Graphic frozen. No estimator extrapolation or fixture substitution."}),lt(n.instruments,{available:f.graphic.available,fixture:!1,state:f.graphic.state,current:f.graphic.current,phase:f.graphic.phase,altitudeM:f.graphic.altitudeM,rollDeg:f.graphic.rollDeg,pitchDeg:f.graphic.pitchDeg,yawDeg:f.graphic.yawDeg});let E=m.rejectedKeys??[];n.note.textContent=E.length>0?`Rejected malformed payloads: ${E.join(", ")}. Retained valid data was not replaced.`:m.lastFailureReason&&m.state!=="fresh"?`Last request issue: ${m.lastFailureReason}`:"Live response fields: online, info, status, wifi, estimator, diagnostics. Each payload must be an object or null.",n.meta.textContent=`Freshness window: ${2e3/1e3} s (fresh through the inclusive boundary) \xB7 Poll: ${1e3/1e3} s \xB7 Request deadline: ${Se/1e3} s \xB7 Sample age: ${f.sampleAgeLabel}`,n.footer.textContent=f.footer,Q(n.inspection,a),n.root.setAttribute("data-state",f.state)},S=()=>{s+=1,l&&(l.abort(),l=null),o=!1},p=()=>{let A=a?.host?.connection;return A?A.connected!==!1&&A.canRead!==!1:!0},b=()=>{if(i)return;let A=a?.host;if(!A||typeof A.request!="function"){d.markFailure("Host request API is unavailable",Date.now()),u();return}if(!p()){o&&S(),d.markFailure("Gateway connection is offline or lacks read access",Date.now()),u();return}if(o)return;o=!0;let m=++s,f=typeof AbortController=="function"?new AbortController:null;l=f,bi(A,{timeoutMs:Se,signal:f?.signal}).then(x=>{i||m!==s||(d.applyResponse(x,Date.now()),u())},x=>{if(i||m!==s)return;let I=x?.code,T=I==="REQUEST_TIMEOUT"?"REQUEST_TIMEOUT: no completion by the 3000 ms deadline; request not retried":I==="ABORTED"?"Telemetry request cancelled":`Telemetry request failed: ${x?.message??"unknown error"}`;d.markFailure(T,Date.now()),u()}).finally(()=>{m===s&&(o=!1,l=null)})},g=setInterval(b,1e3),y=setInterval(u,Qt),h=a?.host?.subscribe?.(()=>{if(!i){if(!p()){o&&S(),d.markFailure("Gateway connection is offline or lacks read access",Date.now()),u();return}b(),u()}}),_=()=>{if(i)return;i=!0,clearInterval(g),clearInterval(y),S(),typeof h=="function"&&h();let A=a?.signal;A&&typeof A.removeEventListener=="function"&&A.removeEventListener("abort",_),n.root.remove()},v=a?.signal;return v&&typeof v.addEventListener=="function"&&(v.aborted?_():v.addEventListener("abort",_,{once:!0})),u(),i||b(),{update(A){i||(a=A,u())},dispose:_}}function Si(e,t){let r=e.ownerDocument??t?.host?.document??globalThis.document;if(!r)throw new Error("ClawCopter widget requires a document to render");let n=r.createElement("style");n.setAttribute(ei,""),n.textContent=ti;let a=`cc-telemetry-title-${Math.random().toString(36).slice(2,10)}`,i=yi(r,a);return e.append(n,i.root),vi(t)?Ai(e,t,r,i,t?.props?.widget?.props?.fixture):_i(e,t,r,i)}var ki={id:Xt,activate(e){let t=e.ui.registerWidget({id:qt,label:"ClawCopter telemetry",mount(r,n){return Si(r,n)}});return()=>{typeof t=="function"&&t()}}};export{Xt as PLUGIN_ID,Se as REQUEST_TIMEOUT_MS,qt as WIDGET_ID,ki as default,Si as mountWidget,bi as requestWithDeadline};
