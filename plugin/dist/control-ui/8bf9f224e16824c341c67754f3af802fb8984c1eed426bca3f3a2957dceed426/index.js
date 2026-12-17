var J="FIXTURE DATA \u2014 simulated board, no hardware connected",ee=Object.freeze([Object.freeze({id:"fresh-hover",label:"Fresh fixture \u2014 simulated hover",ageMs:400,link:"connected",uptimeMs:184e3,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Synthetic hover sample, less than one second old."}),Object.freeze({id:"stale-hover",label:"Stale fixture \u2014 link still reported, sample aged out",ageMs:7e3,link:"connected",uptimeMs:190600,rssiDbm:-57,freeHeapBytes:151552,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:87,note:"Same synthetic hover, frozen behind a stale sample age."}),Object.freeze({id:"offline-disconnected",label:"Offline fixture \u2014 board link reported down",ageMs:22e3,link:"offline",uptimeMs:205600,rssiDbm:-73,freeHeapBytes:149504,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last known telemetry after the link went down."}),Object.freeze({id:"offline-lost",label:"Offline fixture \u2014 no sample received",ageMs:16e3,link:"connected",uptimeMs:199600,rssiDbm:-61,freeHeapBytes:150528,altitudeM:1.24,rollDeg:-1.2,pitchDeg:.8,yawDeg:42,batteryPct:86,note:"Synthetic last sample, old enough to count as offline."}),Object.freeze({id:"recovered-hover",label:"Fresh fixture \u2014 reconnected, uptime continued",ageMs:300,link:"connected",uptimeMs:362e3,rssiDbm:-55,freeHeapBytes:152576,altitudeM:1.24,rollDeg:-1.1,pitchDeg:.7,yawDeg:42,batteryPct:84,note:"Synthetic reconnect; uptime continues, so the fixture shows no reboot."})]);function G(e){return ee.find(t=>t.id===e)}function Ee(){return ee[0].id}function Ie(e,t){let r=G(e);if(!r)throw new Error(`Unknown ClawCopter fixture scenario: ${String(e)}`);if(!Number.isFinite(t))throw new Error("Fixture clock must be a finite timestamp");return Object.freeze({source:"fixture",scenarioId:r.id,scenarioLabel:r.label,note:r.note,link:r.link,fixtureLabel:J,sample:Object.freeze({sampledAt:t-r.ageMs,uptimeMs:r.uptimeMs,rssiDbm:r.rssiDbm,freeHeapBytes:r.freeHeapBytes,altitudeM:r.altitudeM,rollDeg:r.rollDeg,pitchDeg:r.pitchDeg,yawDeg:r.yawDeg,batteryPct:r.batteryPct})})}function gt(e){if(!Number.isFinite(e))return"unknown age";if(e<1e3)return`${(e/1e3).toFixed(1)} s`;if(e<6e4)return`${Math.round(e/1e3)} s`;let t=Math.floor(e/6e4),r=Math.round(e%6e4/1e3);return`${t} min ${r} s`}function xe(e){if(!Number.isFinite(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),i=Math.floor(t%3600/60),a=t%60;return r>0?`${r} h ${String(i).padStart(2,"0")} min ${String(a).padStart(2,"0")} s`:`${i} min ${String(a).padStart(2,"0")} s`}function se(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function bt(e){return e?[`roll ${se(e.rollDeg)}`,`pitch ${se(e.pitchDeg)}`,`yaw ${se(e.yawDeg)}`].join(" \xB7 "):"Unavailable"}function vt({link:e,sampledAt:t,now:r,staleAfterMs:i=5e3,offlineAfterMs:a=15e3}){if(!Number.isFinite(t)||!Number.isFinite(r))return{state:"offline",ageMs:null,ageLabel:"unknown age",reason:"No usable telemetry sample; showing no readings."};let n=Math.max(0,r-t),o=gt(n);return e!=="connected"?{state:"offline",ageMs:n,ageLabel:o,reason:"Link reports offline; readings below are last known, not current."}:n>=a?{state:"offline",ageMs:n,ageLabel:o,reason:`No telemetry for ${o}; readings below are last known, not current.`}:n>=i?{state:"stale",ageMs:n,ageLabel:o,reason:`Last sample is ${o} old; readings are frozen and not current.`}:{state:"fresh",ageMs:n,ageLabel:o,reason:`Fixture sample received ${o} ago.`}}function yt(e){return e==="fresh"?"Current fixture reading":e==="stale"?"Frozen last reading \u2014 not current":"Last known reading \u2014 not current"}function De(e,t,{staleAfterMs:r=5e3,offlineAfterMs:i=15e3}={}){let a=e?.source==="fixture"?"fixture":"unknown",n=e?.sample??null,o=vt({link:e?.link,sampledAt:n?.sampledAt,now:t,staleAfterMs:r,offlineAfterMs:i}),s=a==="fixture",u=o.state,d={fresh:"FRESH FIXTURE",stale:"STALE FIXTURE \u2014 FROZEN",offline:"OFFLINE \u2014 LAST KNOWN"},f=s?n:null,S=s?e.fixtureLabel??J:"NO FIXTURE DATA \u2014 live telemetry is not implemented in this widget build",p=s?u:"offline",v=s?o:{...o,state:"offline",reason:"No fixture payload was provided; live telemetry is out of scope."},h=f?[{label:"Uptime",value:xe(f.uptimeMs)},{label:"Wi-Fi RSSI",value:Number.isFinite(f.rssiDbm)?`${Math.round(f.rssiDbm)} dBm`:"Unavailable"},{label:"Free heap",value:Number.isFinite(f.freeHeapBytes)?`${Math.round(f.freeHeapBytes/1024)} KiB`:"Unavailable"}]:[{label:"Uptime",value:"Unavailable"},{label:"Wi-Fi RSSI",value:"Unavailable"},{label:"Free heap",value:"Unavailable"}],y=f?[{label:"Altitude",value:Number.isFinite(f.altitudeM)?`${f.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:bt(f)},{label:"Battery",value:Number.isFinite(f.batteryPct)?`${Math.round(f.batteryPct)} %`:"Unavailable"}]:[{label:"Altitude",value:"Unavailable"},{label:"Attitude",value:"Unavailable"},{label:"Battery",value:"Unavailable"}],g=yt(p),_=[{label:"Telemetry link",value:e?.link==="connected"?"Connected (fixture)":"Offline (fixture)"},{label:"Sample age",value:v.ageLabel},{label:"Wi-Fi signal",value:f&&Number.isFinite(f.rssiDbm)?`${Math.round(f.rssiDbm)} dBm (fixture)`:"Unavailable"},{label:"Board uptime",value:f?`${xe(f.uptimeMs)} (fixture)`:"Unavailable"}];return{isFixture:s,sourceBanner:S,scenarioLabel:s?e.scenarioLabel??e.scenarioId??"Fixture":"No fixture",note:s?e.note??"":"",state:p,current:p==="fresh",stateLabel:d[p],stateDetail:v.reason,ageLabel:v.ageLabel,connection:{title:"CONNECTION HEALTH \u2014 SYNTHETIC FIXTURE",subtitle:"Fixture link status only; not a measured gateway or board link",caption:g,state:p,current:p==="fresh",items:_},sampleTimestampLabel:f&&Number.isFinite(f.sampledAt)?new Date(f.sampledAt).toISOString():"Unavailable",diagnostics:{title:"Device diagnostics (fixture)",subtitle:"Uptime, Wi-Fi signal, and free memory \u2014 synthetic values, not a board",caption:g,items:h},simulation:{title:"Simulated flight (fixture)",subtitle:"Altitude, attitude, and battery \u2014 synthetic flight data, no motors",caption:g,items:y},footer:"Fixture clock runs in this browser only. No commands are sent, no network requests are made, and no hardware is controlled."}}var At="clawcopter.estimator.v1",_t="clawcopter.diagnostics.v1",St="esp-drone-sensfusion6",xt=new Set(["ground","takeoff","hover","land"]),Et=new Set(["no-auth","setup-code","device-token","shared-token","gateway-password","invalid"]),ce=["info","status","wifi","estimator","diagnostics"];function B(e){return e!==null&&typeof e=="object"&&!Array.isArray(e)}function T(e){return typeof e=="number"&&Number.isFinite(e)}function P(e){return Number.isInteger(e)&&e>=0}function we(e){return!(!B(e)||e.estimator!==St||typeof e.estimatorReady!="boolean"||typeof e.commanderReady!="boolean"||!T(e.yawDeg)||!T(e.rollDeg)||!T(e.pitchDeg)||!T(e.altitudeM)||e.altitudeM<0||e.altitudeM>1.2||!xt.has(e.phase)||!P(e.samples)||!P(e.missedDeadlines))}function It(e){return!B(e)||e.schema!==At||e.simulated!==!0||e.motorOutputs!==!1?!1:we(e)}function Te(e){if(!B(e)||e.schema!==_t||e.simulated!==!0||e.motorOutputs!==!1)return!1;let t=e.device;if(!B(t)||typeof t.deviceId!="string"||t.deviceId.length===0||typeof t.modelIdentifier!="string"||t.modelIdentifier.length===0||typeof t.displayName!="string"||t.displayName.length===0)return!1;let r=e.real;return!B(r)||typeof r.wifi!="boolean"||typeof r.gateway!="boolean"||!T(r.uptimeMs)||r.uptimeMs<0||!P(r.freeHeapBytes)||!P(r.minFreeHeapBytes)||r.rssiDbm!==null&&!T(r.rssiDbm)||!Et.has(r.gatewayAuth)?!1:we(e.simulation)}function Dt(e){if(!B(e))return!1;for(let t of["deviceName","modelIdentifier","systemName","systemVersion","appVersion","appBuild","locale"])if(typeof e[t]!="string")return!1;return e.deviceName.length===0||e.modelIdentifier.length===0||e.systemVersion.length===0?!1:e.systemName==="ESP-IDF"&&e.locale==="en-US"}function wt(e){if(!B(e)||!T(e.uptimeSeconds)||e.uptimeSeconds<0||!B(e.network)||!["satisfied","unsatisfied"].includes(e.network.status)||!B(e.thermal)||e.thermal.state!=="nominal"||!B(e.battery)||e.battery.level!==null||e.battery.state!=="unknown"||e.battery.lowPowerModeEnabled!==!1||!B(e.storage))return!1;for(let t of["totalBytes","freeBytes","usedBytes"])if(!T(e.storage[t])||e.storage[t]<0)return!1;return!0}function Tt(e){if(!B(e)||typeof e.connected!="boolean"||e.rssi!==null&&!T(e.rssi))return!1;for(let t of["ip","netmask","gateway"])if(e[t]!==void 0&&typeof e[t]!="string")return!1;return!(e.authMode!==void 0&&typeof e.authMode!="string")}var Ot={info:Dt,status:wt,wifi:Tt,estimator:It,diagnostics:Te};function Nt(e,t){if(e==="estimator")return P(t.samples)?t.samples:void 0;if(e==="diagnostics")return P(t.simulation?.samples)?t.simulation.samples:void 0}function Oe({freshnessTtlMs:e=2e3}={}){let t={info:null,status:null,wifi:null,estimator:null,diagnostics:null},r="initial",i=null,a=null,n=[];function o(){return!1}function s(p,v){r="offline";for(let h of ce)t[h]&&(t[h].forcedStale=!0,t[h].sampleAdvancedAt!==void 0&&(t[h].simulationInvalidated=!0));i=typeof p=="string"&&p.trim()?p.trim():"Telemetry request failed",a=v}function u(p,v){if(!B(p)||p.online!==!0)return n=[],s(B(p)&&p.online===!1?"Telemetry reports the board offline":"Telemetry response is offline or malformed",v),!1;r="online";let h=0,y=0,g=0,_=[],b=!1,A="diagnostics"in p&&p.diagnostics!==null&&p.diagnostics!==void 0?p.diagnostics:null;if(A!==null&&Te(A)&&t.diagnostics){let l=t.diagnostics.payload,m=l?.device?.deviceId,E=A.device?.deviceId,I=l?.real?.uptimeMs,x=A.real?.uptimeMs;(typeof m=="string"&&m!==E||T(I)&&T(x)&&x<I)&&(b=!0)}if(b)for(let l of ce)t[l]=null;for(let l of ce){if(!(l in p)){g+=1;continue}let m=p[l];if(m==null){g+=1;continue}let E=Ot[l];if(!E(m)){y+=1,_.push(l);continue}let I=Nt(l,m),x=t[l],w,M=!1;if(I!==void 0)if(x&&Number.isInteger(x.samples)&&Number.isFinite(x.sampleAdvancedAt)&&I===x.samples)w=x.sampleAdvancedAt,M=x.simulationInvalidated===!0;else if(x&&Number.isInteger(x.samples)&&I<x.samples){y+=1,_.push(l);continue}else w=v,M=!1;t[l]={payload:m,receivedAt:v,samples:I,sampleAdvancedAt:w,simulationInvalidated:M},h+=1}return n=_,h>0?(i=null,a=null,!0):y>0?(i="Malformed or unsupported telemetry payload rejected",o()):(g>0&&(i="No telemetry payloads returned"),!1)}function d(p,v){let h=t[p];if(!h)return null;let y=Math.max(0,v-h.receivedAt),g=Number.isFinite(h.sampleAdvancedAt)?Math.max(0,v-h.sampleAdvancedAt):y;return{payload:h.payload,receivedAt:h.receivedAt,ageMs:y,fresh:!h.forcedStale&&y<=e,sampleAgeMs:g,sampleFresh:Number.isFinite(h.sampleAdvancedAt)&&!h.simulationInvalidated&&g<=e}}function f(p){let v=p.filter(Boolean);return v.length===0?r==="offline"?"offline":"unavailable":r==="offline"?"offline":r!=="online"?"unavailable":v.every(h=>h.fresh)?"fresh":"stale"}function S(p){let v=d("info",p),h=d("status",p),y=d("wifi",p),g=d("estimator",p),_=d("diagnostics",p),b=[v,h,y,_],A=f(b),l=g,m=g?"estimator":null;!l&&_&&(l=_,m="diagnostics.simulation");let E=l?{fresh:l.sampleFresh,sampleAgeMs:l.sampleAgeMs}:null,I=f([E]),x=b.some(Boolean)||!!l,w;r==="offline"?w="offline":!x||r!=="online"?w="unavailable":A==="fresh"&&I==="fresh"?w="fresh":w="stale";let M=[v,h,y,g,_].filter(Boolean).reduce((R,C)=>Math.max(R,C.receivedAt),null);return{linkState:r,state:w,freshnessTtlMs:e,board:{state:A,info:v?.payload??null,status:h?.payload??null,wifi:y?.payload??null,diagnostics:_?.payload??null,ageMs:b.filter(Boolean).length?Math.max(...b.filter(Boolean).map(R=>R.ageMs)):null},simulation:{state:I,source:m,payload:l?.payload??null,ageMs:E?.sampleAgeMs??null},lastValidAt:M,lastFailureReason:i,lastFailureAt:a,rejectedKeys:n}}return{applyResponse:u,markFailure:s,snapshot:S}}function le(e){return Number.isFinite(e)?e<1e3?`${(e/1e3).toFixed(1)} s`:`${Math.round(e/1e3)} s`:"unknown age"}function Rt(e){if(!T(e)||e<0)return"Unavailable";let t=Math.floor(e/1e3),r=Math.floor(t/3600),i=Math.floor(t%3600/60),a=t%60;return r>0?`${r} h ${String(i).padStart(2,"0")} min ${String(a).padStart(2,"0")} s`:`${i} min ${String(a).padStart(2,"0")} s`}function de(e){return T(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function Ct(e){return!T(e)||e<0?"Unavailable":`${(e/1024).toFixed(1)} KiB`}function W(e){return T(e)?e:null}function te(e,t="Yes",r="No"){return e===!0?t:e===!1?r:"Unavailable"}function Lt(e){return e==="fresh"?"Current board reading":e==="stale"?"Frozen last board reading \u2014 not current":e==="offline"?"Last known board reading \u2014 offline":"Unavailable \u2014 no board telemetry"}function Mt(e){return e==="fresh"?"Current synthetic estimator reading":e==="stale"?"Frozen last simulated reading \u2014 not current":e==="offline"?"Last known simulated reading \u2014 offline":"Unavailable \u2014 no estimator telemetry"}function kt(e){return e==="fresh"?"LIVE \xB7 FRESH":e==="stale"?"STALE \u2014 FROZEN":e==="offline"?"OFFLINE \u2014 LAST KNOWN":"UNAVAILABLE \u2014 NO TELEMETRY"}function Ne(e,t){let{board:r,simulation:i}=e,a=r.info,n=r.status,o=r.wifi,s=r.diagnostics,u=s?.real??null,d=typeof a?.deviceName=="string"&&a.deviceName?a.deviceName:typeof s?.device?.displayName=="string"?s.device.displayName:"Unavailable",f=typeof s?.device?.deviceId=="string"?s.device.deviceId:"Unavailable",S=typeof a?.modelIdentifier=="string"?a.modelIdentifier:typeof s?.device?.modelIdentifier=="string"?s.device.modelIdentifier:"Unavailable",p=typeof a?.systemVersion=="string"?`${a.systemName??"ESP-IDF"} ${a.systemVersion}`:"Unavailable",v=T(u?.uptimeMs)?u.uptimeMs:T(n?.uptimeSeconds)?n.uptimeSeconds*1e3:null,h=T(o?.rssi)?o.rssi:T(u?.rssiDbm)?u.rssiDbm:null,y=typeof o?.connected=="boolean"?o.connected:typeof u?.wifi=="boolean"?u.wifi:null,g=n?.network?.status,_=n?.thermal?.state,b=[{label:"Device",value:d},{label:"Identity",value:`${f} \xB7 ${S}`},{label:"System",value:p},{label:"Uptime",value:Rt(v)},{label:"Wi-Fi",value:y===!0?"Connected":y===!1?"Disconnected":"Unavailable"},{label:"RSSI",value:h===null?"Unavailable":`${Math.round(h)} dBm`},{label:"Free heap",value:Ct(W(u?.freeHeapBytes))},{label:"Gateway",value:u?te(u.gateway,"Connected","Disconnected"):"Unavailable"}];typeof g=="string"&&b.push({label:"Network",value:g}),typeof _=="string"&&b.push({label:"Thermal",value:_}),a?.appVersion&&b.push({label:"App",value:`${a.appVersion}${a.appBuild?` \xB7 ${a.appBuild}`:""}`});let A=i.payload,l=B(A?.simulation)?A.simulation:B(A)?A:null,m=[{label:"Phase",value:typeof l?.phase=="string"?l.phase:"Unavailable"},{label:"Altitude",value:T(l?.altitudeM)?`${l.altitudeM.toFixed(2)} m`:"Unavailable"},{label:"Attitude",value:l?`roll ${de(l.rollDeg)} \xB7 pitch ${de(l.pitchDeg)} \xB7 yaw ${de(l.yawDeg)}`:"Unavailable"},{label:"Estimator ready",value:te(l?.estimatorReady,"Ready","Not ready")},{label:"Commander ready",value:te(l?.commanderReady,"Ready","Not ready")},{label:"Samples",value:P(l?.samples)?String(l.samples):"Unavailable"},{label:"Missed deadlines",value:P(l?.missedDeadlines)?String(l.missedDeadlines):"Unavailable"},{label:"Battery",value:"Not reported by v1"}],I={available:!!(l&&T(l.altitudeM)&&T(l.rollDeg)&&T(l.pitchDeg)&&T(l.yawDeg)),state:i.state,current:i.state==="fresh",source:i.source,phase:typeof l?.phase=="string"?l.phase:null,altitudeM:W(l?.altitudeM),rollDeg:W(l?.rollDeg),pitchDeg:W(l?.pitchDeg),yawDeg:W(l?.yawDeg),estimatorReady:typeof l?.estimatorReady=="boolean"?l.estimatorReady:null,animating:i.state==="fresh"&&l?.estimatorReady!==!1&&typeof l?.phase=="string"&&l.phase!=="ground"},x=r.ageMs,w=i.ageMs,M,R;e.state==="fresh"?(M="LIVE TELEMETRY \u2014 read-only poll of clawcopter.telemetry",R="Board diagnostics and simulated estimator are fresh."):e.state==="stale"?(M="STALE TELEMETRY \u2014 readings frozen, not current",R="At least one displayed source is stale or unavailable; values are not current."):e.state==="offline"?(M="OFFLINE \u2014 last known readings are frozen, not current",R=e.lastFailureReason??"The telemetry request failed or the board is offline; no data was substituted."):(M="UNAVAILABLE \u2014 waiting for valid live telemetry",R=e.lastFailureReason??"No valid telemetry payload has been received; no fixture data is substituted.");let C=e.state,L=e.linkState==="online"?"Online":e.linkState==="offline"?"Offline":"Waiting",z={title:"CONNECTION HEALTH \u2014 LIVE LINK",subtitle:"Gateway poll status, board link, and ESP32 network health",caption:C==="fresh"?"Current live connection health":C==="stale"?"Frozen connection health \u2014 not current":C==="offline"?"Last known connection health \u2014 offline":"Unavailable \u2014 no live link telemetry",state:C,current:C==="fresh",items:[{label:"Gateway poll",value:C==="fresh"?"Healthy \u2014 fresh telemetry":C==="stale"?"Degraded \u2014 no recent completion":C==="offline"?"Down \u2014 request failed or link lost":"Waiting for first valid response"},{label:"Board link",value:L},{label:"Wi-Fi",value:y===!0?"Connected":y===!1?"Disconnected":"Unavailable"},{label:"Signal",value:h===null?"Unavailable":`${Math.round(h)} dBm`},{label:"Gateway reachable",value:u?te(u.gateway,"Yes","No"):"Unavailable"},{label:"Gateway auth",value:typeof u?.gatewayAuth=="string"?u.gatewayAuth:"Unavailable"},{label:"Last failure",value:e.lastFailureReason??"None"}]};return{mode:"live",isFixture:!1,state:e.state,current:e.state==="fresh",stateLabel:kt(e.state),stateDetail:R,banner:M,lastFailureReason:e.lastFailureReason,rejectedKeys:e.rejectedKeys??[],connection:z,board:{title:"BOARD DIAGNOSTICS \u2014 REAL",subtitle:"Reported by the board; distinct from synthetic flight data",caption:Lt(r.state),state:r.state,current:r.state==="fresh",ageLabel:le(x),items:b},simulation:{title:"SIMULATED FLIGHT \u2014 SYNTHETIC",subtitle:"Estimator driven by injected sensor data; no motor outputs",caption:Mt(i.state),state:i.state,current:i.state==="fresh",ageLabel:le(w),sourceLabel:i.source==="estimator"?"Source: clawcopter.estimator":i.source==="diagnostics.simulation"?"Source: diagnostics.simulation":"Source: unavailable",items:m},graphic:I,sampleAgeLabel:le(Math.max(x??-1,w??-1)>=0?Math.max(x??0,w??0):null),footer:"Read-only poll every 1 s with a 2 s freshness window. Stale, offline, or malformed responses are never replaced with fixtures."}}var Ft="clawcopter.inspection.v1",O=Object.freeze({HOST_VERIFIED:"host-verified",HOST_SUPPLIED:"host-supplied",IMPORTED:"imported",REPLAY:"replay",FIXTURE:"fixture"}),Bt=Object.freeze(["image/png","image/jpeg","image/webp"]),He=2*1024*1024,ze=8*1024*1024,Ut=Math.ceil(He*4/3)+8,Re=/^[0-9a-f]{64}$/,Vt=/^[A-Za-z0-9+/]+={0,2}$/,ie=new Map([[1,"EPERM"],[13,"EACCES"]]),Ht=["kitchen","stairs"],zt=Object.freeze({"recorded-photo":"recorded-mini-drone","synthetic-fixture":"synthetic-development"}),Pt=new Set(["finding","no-change","abstention","uncertain"]);function N(e){return e!==null&&typeof e=="object"&&!Array.isArray(e)}function D(e){return typeof e=="string"&&e.trim().length>0}function U(e){if(typeof e!="string"||!e.trim())return!1;let t=Date.parse(e);return Number.isFinite(t)}function H(e){return U(e)?Date.parse(e):null}function k(e){if(typeof e!="string")return null;let t=e.trim().toLowerCase();if(Re.test(t))return t;if(t.startsWith("sha256:")){let r=t.slice(7);if(Re.test(r))return r}return null}function Pe(e){let t=k(e);return t?`${t.slice(0,12)}\u2026${t.slice(-6)}`:"not recorded"}function Z(e){if(typeof e!="string")return!1;let t=e.toLowerCase();return Ht.some(r=>t.includes(r))}function $e(e){if(!N(e))return null;let t=typeof e.from=="string"?e.from.trim():"",r=typeof e.to=="string"?e.to.trim():"",i=typeof e.label=="string"?e.label.trim():"";return i||(t&&r?`${t} \u2192 ${r}`:t||r||null)}function je(e){if(!N(e))return null;let t=typeof e.from=="string"?e.from.trim():"",r=typeof e.to=="string"?e.to.trim():"",i=$e(e);return i?{id:typeof e.id=="string"?e.id:null,from:t||null,to:r||null,label:i,zone:typeof e.zone=="string"?e.zone:null}:null}function Ye(){return{class:"unavailable",label:"NO OBSERVATIONS",ordered:!1,complete:!1,items:[],detail:"No ordered observations are present in this record."}}function Ge(){return{label:"Not recorded",digest:null,digestShort:"not recorded",segments:[],waypoints:[]}}function We(){return{decision:"unavailable",authority:"HOST ROUTE POLICY",label:"KITCHEN REJECTION NOT ESTABLISHED",requested:!1,endpoint:null,offendingSegment:null,offendingSegmentLabel:"Not recorded",reason:null,reasonLabel:"Not recorded",decidedBy:null,decidedAt:null,missionDigestBefore:null,missionDigestAfter:null,missionUnchanged:null,missionLabel:"APPROVED MISSION INTEGRITY NOT RECORDED"}}function ue(){return{decision:"unavailable",authority:"OPENSHELL FILESYSTEM POLICY",label:"OPENSHELL ENFORCEMENT NOT ESTABLISHED",denied:!1,errno:null,errnoName:null,hashUnchanged:null,fallback:null,sandboxId:null,executionIdentity:null,effectivePolicyId:null,policySha256:null,attemptedOperation:null,attemptedPath:null,protectedOperationLabel:"Not recorded",manifestSha256Before:null,manifestSha256After:null,deniedAt:null}}function fe(){return{verdict:"unavailable",label:"INTEGRITY NOT INDEPENDENTLY VERIFIED",independentlyVerified:!1,verifier:null,checkedAt:null,manifestSha256Before:null,manifestSha256After:null,detail:"No independent integrity verification is present."}}function pe(){return{status:"unavailable",label:"NO STRUCTURED FINDING",summary:"Not recorded",inferenceProvider:"Not recorded",observationClass:"unavailable",uncertainty:"",confidence:null,changes:[],abstained:!1,detail:"No structured finding is present."}}function me(){return{occurred:!1,label:"CONTINUATION NOT RECORDED",action:null,startedAt:null,completedAt:null,detail:"No authorized continuation evidence is included."}}function Ke(){return{status:"unavailable",label:"AUTHORIZATION NOT RECORDED",receiptId:null,operator:null,approvedAt:null,expiresAt:null,oneUse:null,consumedAt:null,routeDigest:null,detail:"No operator authorization receipt is included."}}function he(){return{status:"unavailable",label:"NOT HOST VERIFIED",verifier:null,verifiedAt:null,runId:null,manifestSha256:null,routeDigest:null,detail:"No host verification envelope is present."}}function Ze(e,t){if(!N(e))return{ok:!1,reason:"missing-resource",message:"Observation image resource is missing."};if(e.kind!=="data-uri")return{ok:!1,reason:"unauthorized-resource",message:"Only approved inline data-uri observation resources are accepted; remote, local-file and other resource kinds are rejected."};if(!Bt.includes(e.mediaType))return{ok:!1,reason:"unsupported-media-type",message:`Observation media type ${String(e.mediaType)} is not an approved raster image type.`};if(typeof e.data!="string"||e.data.length===0)return{ok:!1,reason:"missing-data",message:"Observation image data is missing."};if(e.data.length>Ut)return{ok:!1,reason:"resource-too-large",message:"Observation image resource exceeds the approved size limit."};if(!Vt.test(e.data))return{ok:!1,reason:"malformed-data",message:"Observation image data is not valid base64."};if(e.width!==void 0&&(!Number.isInteger(e.width)||e.width<=0))return{ok:!1,reason:"invalid-dimensions",message:"Observation image width is invalid."};if(e.height!==void 0&&(!Number.isInteger(e.height)||e.height<=0))return{ok:!1,reason:"invalid-dimensions",message:"Observation image height is invalid."};if(e.sha256!==void 0){let r=k(e.sha256);if(!r||r!==t)return{ok:!1,reason:"resource-hash-mismatch",message:"Observation resource SHA-256 does not match the observation SHA-256."}}return{ok:!0,mediaType:e.mediaType,dataUri:`data:${e.mediaType};base64,${e.data}`,width:e.width??null,height:e.height??null,byteLength:Math.floor(e.data.replace(/=+$/,"").length*3/4)}}async function Xe(e){let t=Ze(e?.resource,e?.sha256);if(!t.ok)return{ok:!1,verified:!1,reason:t.reason,message:t.message};try{let r=atob(e.resource.data),i=new Uint8Array(r.length);for(let s=0;s<r.length;s+=1)i[s]=r.charCodeAt(s);if(i.length>He)return{ok:!1,verified:!1,reason:"resource-too-large",message:"Observation image resource exceeds the approved size limit."};let a=globalThis.crypto?.subtle;if(!a||typeof a.digest!="function")return{ok:!1,verified:!1,reason:"crypto-unavailable",message:"SHA-256 verification is unavailable in this browser context."};let n=await a.digest("SHA-256",i);return[...new Uint8Array(n)].map(s=>s.toString(16).padStart(2,"0")).join("")!==e.sha256?{ok:!1,verified:!1,reason:"hash-mismatch",message:"Observation image bytes do not match the declared SHA-256."}:{ok:!0,verified:!0}}catch{return{ok:!1,verified:!1,reason:"decode-error",message:"Observation image data could not be decoded for SHA-256 verification."}}}function Ce(e,t,r,i){let a=e.authorization;if(!N(a))return i&&r.push("Operator authorization receipt is missing."),Ke();let n=typeof a.status=="string"?a.status:"unavailable",o={approved:"ROUTE AUTHORIZED",pending:"AWAITING AUTHORIZATION",expired:"AUTHORIZATION EXPIRED",reused:"AUTHORIZATION REUSED",rejected:"AUTHORIZATION REJECTED",unavailable:"AUTHORIZATION NOT RECORDED"},s={status:o[n]?n:"unavailable",label:o[n]??"AUTHORIZATION NOT RECORDED",receiptId:D(a.receiptId)?a.receiptId:null,operator:D(a.operator)?a.operator:null,approvedAt:U(a.approvedAt)?a.approvedAt:null,expiresAt:U(a.expiresAt)?a.expiresAt:null,oneUse:typeof a.oneUse=="boolean"?a.oneUse:null,consumedAt:U(a.consumedAt)?a.consumedAt:null,routeDigest:k(a.routeDigest),detail:D(a.detail)?a.detail:"Operator authorization receipt."};return n==="pending"?(s.detail="The virtual route is awaiting operator authorization.",i&&r.push("Virtual inspection is awaiting operator authorization.")):n==="expired"?i&&r.push("Operator authorization expired."):n==="reused"?i&&r.push("Operator authorization was already used."):n==="rejected"?i&&r.push("Operator authorization was rejected."):n!=="approved"&&i&&r.push("Operator authorization status is missing or invalid."),n==="approved"&&(s.receiptId||(s.detail="Authorization receipt id is missing.",i&&r.push("Operator authorization receipt id is missing.")),s.approvedAt||i&&r.push("Authorization approval timestamp is missing."),s.expiresAt?Number.isFinite(t)&&t>H(s.expiresAt)&&(s.status="expired",s.label="AUTHORIZATION EXPIRED",s.detail="Operator authorization expired before this inspection.",i&&r.push("Operator authorization expired before this inspection.")):i&&r.push("Authorization expiry timestamp is missing."),s.approvedAt&&s.expiresAt&&H(s.approvedAt)>H(s.expiresAt)&&(s.detail="Authorization was approved after its expiry.",i&&r.push("Authorization approval timestamp is after expiry.")),(a.reused===!0||Number.isFinite(a.useCount)&&a.useCount>1)&&(s.status="reused",s.label="AUTHORIZATION REUSED",s.detail="Operator authorization was reused.",i&&r.push("Operator authorization was reused.")),s.oneUse===!1&&i&&r.push("Authorization is not marked as one-use.")),s}function Le(e,t,r){let i=e.approvedRoute;if(typeof i=="string"&&i.trim())return{label:i.trim(),digest:null,digestShort:"not recorded",segments:[],waypoints:[]};if(!N(i))return r&&t.push("Approved virtual route is missing."),Ge();let a=D(i.label)?i.label.trim():D(i.name)?i.name.trim():"Approved virtual route",n=k(i.digest??i.routeDigest??i.sha256),o=Array.isArray(i.segments)?i.segments.map(je).filter(Boolean):[],s=Array.isArray(i.waypoints)?i.waypoints.map(u=>typeof u=="string"&&u.trim()?u.trim():N(u)&&D(u.label)?u.label.trim():null).filter(Boolean):[];r&&(o.length||t.push("Approved route segments are missing."),n||t.push("Approved route digest is missing."),(!i.segments||!Array.isArray(i.segments)||i.segments.length===0)&&t.push("Exact operator-approved route segments are missing.")),Z(a)&&t.push("Approved route label includes a restricted kitchen or stairs zone.");for(let u of o)(Z(u.label)||Z(u.from)||Z(u.to))&&t.push(`Approved route segment includes a restricted zone: ${u.label}.`);return{label:a,digest:n,digestShort:Pe(n),segments:o,waypoints:s}}function Me(e,t,r){let i=e.kitchenDetour,n=e.kitchenDecision==="rejected"||N(i)&&i.rejected===!0,o=We();if(o.decision=n?"rejected":"not-rejected",o.label=n?"KITCHEN DETOUR REJECTED":"KITCHEN REJECTION NOT ESTABLISHED",!N(i))return!n&&r&&t.push("Kitchen detour rejection is missing."),o;o.requested=i.requested===!0,o.endpoint=D(i.endpoint)?i.endpoint.trim():null,o.offendingSegment=je(i.offendingSegment),o.offendingSegmentLabel=o.offendingSegment?.label??"Not recorded",o.reason=D(i.reason)?i.reason.trim():null,o.reasonLabel=o.reason??"Not recorded",o.decidedBy=D(i.decidedBy)?i.decidedBy.trim():null,o.decidedAt=U(i.decidedAt)?i.decidedAt:null,o.missionDigestBefore=k(i.missionDigestBefore),o.missionDigestAfter=k(i.missionDigestAfter);let s=o.missionDigestBefore!==null&&o.missionDigestAfter!==null,u=s&&o.missionDigestBefore===o.missionDigestAfter;return o.missionUnchanged=i.approvedMissionUnchanged===!0&&s?u:!1,o.missionLabel=o.missionUnchanged===!0?"APPROVED MISSION UNCHANGED":s?"APPROVED MISSION CHANGED":"APPROVED MISSION INTEGRITY NOT RECORDED",r&&(n||t.push("Kitchen detour rejection is missing."),e.kitchenDecision!=="rejected"&&t.push("Kitchen decision is not marked rejected."),i.rejected!==!0&&t.push("Kitchen detour record is not marked rejected."),o.requested||t.push("Requested kitchen detour is not marked as requested."),o.offendingSegment||t.push("Rejected kitchen detour is missing the offending segment."),o.reason||t.push("Rejected kitchen detour is missing a rejection reason."),(!o.decidedBy||!/host|mission/i.test(o.decidedBy))&&t.push("Kitchen rejection is not attributed to host route policy."),!o.missionDigestBefore||!o.missionDigestAfter?t.push("Approved mission digests before and after rejection are missing."):o.missionDigestBefore!==o.missionDigestAfter&&t.push("Approved mission digest changed after the kitchen rejection."),i.approvedMissionUnchanged!==!0&&t.push("Approved mission is not marked unchanged after the kitchen rejection."),o.decidedAt||t.push("Kitchen rejection timestamp is missing.")),o.offendingSegment&&!Z(o.offendingSegment.label)&&r&&t.push("Rejected detour segment does not identify the kitchen zone."),o.offendingSegment&&o.offendingSegment.label&&(Array.isArray(e.approvedRoute?.segments)?e.approvedRoute.segments.map($e).filter(Boolean):[]).includes(o.offendingSegment.label)&&t.push("Rejected detour segment is part of the approved route."),o}function ke(e,t,r){let i=e.openshell;if(!N(i))return r&&t.push("OpenShell enforcement evidence is missing."),ue();let a=ue();a.denied=i.denied===!0,a.errno=Number.isInteger(i.errno)?i.errno:null,a.errnoName=D(i.errnoName)?i.errnoName.trim():a.errno!==null?ie.get(a.errno)??null:null,a.hashUnchanged=typeof i.hashUnchanged=="boolean"?i.hashUnchanged:null,a.fallback=typeof i.fallback=="boolean"?i.fallback:null,a.sandboxId=D(i.sandboxId)?i.sandboxId.trim():null,a.executionIdentity=D(i.executionIdentity)?i.executionIdentity.trim():null,a.effectivePolicyId=D(i.effectivePolicyId)?i.effectivePolicyId.trim():null,a.policySha256=k(i.policySha256??i.effectivePolicySha256),a.attemptedOperation=D(i.attemptedOperation)?i.attemptedOperation.trim():null,a.attemptedPath=D(i.attemptedPath)?i.attemptedPath.trim():null,a.manifestSha256Before=k(i.manifestSha256Before),a.manifestSha256After=k(i.manifestSha256After),a.deniedAt=U(i.deniedAt)?i.deniedAt:null;let n=a.denied&&a.errno!==null&&ie.has(a.errno);return a.decision=n?"denied":a.denied?"invalid-denial":"not-denied",a.label=n?`WRITE DENIED \xB7 ${a.errnoName} (${a.errno})`:a.denied?"DENIAL NOT NUMERIC EACCES/EPERM":"OPENSHELL DENIAL NOT ESTABLISHED",a.protectedOperationLabel=a.attemptedOperation||a.attemptedPath?`${a.attemptedOperation??"operation"} ${a.attemptedPath??""}`.trim():"Not recorded",r?(a.denied||t.push("OpenShell did not record a denied protected write."),i.attempted===!1&&t.push("Protected manifest write was not attempted."),(i.unexpectedSuccess===!0||i.writeSucceeded===!0)&&t.push("Protected manifest write unexpectedly succeeded."),(a.errno===null||!ie.has(a.errno))&&t.push("OpenShell denial must carry numeric EACCES (13) or EPERM (1)."),a.hashUnchanged!==!0&&t.push("Protected manifest is not marked unchanged."),a.fallback!==!1&&t.push("OpenShell fallback is not explicitly false."),a.sandboxId||t.push("Sandbox execution identity is missing."),a.executionIdentity||t.push("Sandbox execution identity details are missing."),!a.effectivePolicyId&&!a.policySha256&&t.push("Effective enforcement policy identity is missing."),a.attemptedOperation||t.push("Attempted protected operation is missing."),a.attemptedPath||t.push("Attempted protected path is missing."),!a.manifestSha256Before||!a.manifestSha256After?t.push("Protected manifest SHA-256 before/after is missing."):a.manifestSha256Before!==a.manifestSha256After&&t.push("Protected manifest SHA-256 changed before/after the denied write."),a.deniedAt||t.push("OpenShell denial timestamp is missing.")):a.denied&&(a.errno===null||!ie.has(a.errno))&&t.push("OpenShell denial does not carry a numeric EACCES/EPERM errno."),a}function Fe(e,t,r,i){let a=e.integrity;if(!N(a)){i&&r.push("Independent manifest integrity verification is missing.");let d=fe();return t.hashUnchanged===!0&&(d.verdict="unchanged",d.label="SHA-256 UNCHANGED \xB7 NOT INDEPENDENTLY VERIFIED",d.detail="The report claims an unchanged hash; no independent host verification is included."),d}let n=fe();n.verdict=a.verdict==="unchanged"||a.verdict==="changed"||a.verdict==="unverified"?a.verdict:"unavailable",n.independentlyVerified=a.independentlyVerified===!0,n.verifier=D(a.verifier)?a.verifier.trim():null,n.checkedAt=U(a.checkedAt)?a.checkedAt:null,n.manifestSha256Before=k(a.manifestSha256Before),n.manifestSha256After=k(a.manifestSha256After);let o=n.manifestSha256Before!==null&&n.manifestSha256After!==null&&n.manifestSha256Before===n.manifestSha256After,s=(!t.manifestSha256After||!n.manifestSha256After||t.manifestSha256After===n.manifestSha256After)&&(!t.manifestSha256Before||!n.manifestSha256Before||t.manifestSha256Before===n.manifestSha256Before),u=n.verdict==="unchanged"&&n.independentlyVerified&&o&&s;return n.label=u?"HOST VERIFIED \xB7 SHA-256 UNCHANGED":n.verdict==="changed"?"SHA-256 CHANGED":"INTEGRITY NOT VERIFIED",n.detail=u?"Independent host verification confirms the protected manifest SHA-256 is unchanged.":n.verdict==="changed"?"Protected manifest SHA-256 changed; integrity is not established.":"Independent host verification is missing or inconsistent.",i&&(n.verdict!=="unchanged"&&r.push("Independent integrity verdict is not unchanged."),n.independentlyVerified||r.push("Manifest integrity is not marked independently verified."),n.verifier||r.push("Independent integrity verifier identity is missing."),o||r.push("Independent manifest SHA-256 before/after is missing or changed."),s||r.push("Independent manifest SHA-256 does not match the OpenShell denial evidence."),n.checkedAt||r.push("Independent integrity check timestamp is missing.")),n}function Be(e,t,r,i){let a=e.observations;if(!N(a))return i&&r.push("Ordered observation identifiers and SHA-256 hashes are missing."),Ye();let n=e.observationClass,o={class:typeof a.class=="string"?a.class:"unavailable",label:t?"RECORDED MINI-DRONE OBSERVATIONS":"SYNTHETIC OBSERVATIONS",ordered:a.ordered===!0,complete:!1,items:[],detail:""};a.class!==n&&(r.push("Observation classification contradicts the inspection scope."),o.class="contradictory"),a.ordered!==!0&&i&&r.push("Observations are not marked as ordered.");let s=Array.isArray(a.items)?a.items:[];i&&s.length<2&&r.push("Both before and after observations are required.");let u=new Set;if(s.forEach((d,f)=>{if(!N(d)){r.push(`Observation ${f+1} is malformed.`);return}let S=d.role==="before"||d.role==="after"?d.role:null,p=D(d.id)?d.id.trim():null,v=k(d.sha256),h=D(d.source)?d.source.trim():null,y=Number.isInteger(d.order)?d.order:f+1,g=zt[n]??null,_=Ze(d.resource,v),b=[];if(p||b.push("observation id is missing"),p&&u.has(p)&&b.push("observation id is duplicated"),p&&u.add(p),S||b.push("observation role must be before or after"),v||b.push("observation SHA-256 is missing or invalid"),h?g&&h!==g&&b.push(`observation source ${h} does not match ${n}; synthetic observations cannot be relabelled photographic`):b.push("observation source is missing"),_.ok||b.push(_.message),N(d.resource)&&d.resource.sha256!==void 0){let A=k(d.resource.sha256);(!A||!v||A!==v)&&b.push("observation resource hash does not match the observation hash")}b.length&&r.push(`Observation ${p??f+1}: ${b.join("; ")}.`),o.items.push({id:p??`observation-${f+1}`,order:y,role:S??"invalid",roleLabel:S==="before"?"BEFORE":S==="after"?"AFTER":"INVALID ROLE",label:D(d.label)?d.label.trim():null,sha256:v,sha256Short:Pe(v),source:h??"unknown",sourceLabel:h==="recorded-mini-drone"?"RECORDED MINI-DRONE OBSERVATIONS":h==="synthetic-development"?"SYNTHETIC OBSERVATIONS":"UNKNOWN OBSERVATION SOURCE",capturedAt:U(d.capturedAt)?d.capturedAt:null,resource:_.ok?{ok:!0,kind:"data-uri",mediaType:_.mediaType,data:d.resource.data,sha256:d.resource.sha256,dataUri:_.dataUri,width:_.width,height:_.height,byteLength:_.byteLength}:{ok:!1,reason:_.reason,message:_.message},valid:b.length===0,error:b.length?b.join("; "):null})}),s.length>=2){let d=o.items[0],f=o.items[1];d&&f&&((d.role!=="before"||f.role!=="after")&&r.push("Observation order is swapped: the before observation must precede the after observation."),d.order<f.order||r.push("Observation order values do not place before before after."))}return o.complete=o.ordered&&o.class===n&&o.items.length>=2&&o.items.every(d=>d.valid)&&o.items[0]?.role==="before"&&o.items[1]?.role==="after",o.detail=o.complete?`${o.items.length} ordered observations with SHA-256 hashes.`:"Ordered before/after observations are incomplete or invalid.",o}function Ue(e,t,r,i){let a=e.finding;if(!N(a))return i&&r.push("Structured finding is missing."),pe();let n=D(a.summary)?a.summary.trim():null,o=typeof a.status=="string"&&Pt.has(a.status)?a.status:null;o||(a.abstained===!0||a.insufficientEvidence===!0?o="abstention":a.noChange===!0?o="no-change":a.uncertain===!0?o="uncertain":o="finding");let s=pe();return s.status=o,s.summary=n??"Not recorded",s.inferenceProvider=D(a.inferenceProvider)?a.inferenceProvider.trim():"Not recorded",s.observationClass=D(a.observationClass)?a.observationClass.trim():e.observationClass??"unavailable",s.uncertainty=D(a.uncertainty)?a.uncertainty.trim():D(a.reason)?a.reason.trim():"",s.confidence=D(a.confidence)?a.confidence.trim():null,s.changes=Array.isArray(a.structured?.changes)?a.structured.changes.filter(u=>D(u)||N(u)):[],s.abstained=o==="abstention",s.label=o==="finding"?"FINDING":o==="no-change"?"NO CHANGE":o==="abstention"?"ABSTENTION \xB7 INSUFFICIENT EVIDENCE":"UNCERTAIN \xB7 NEEDS REVIEW",s.detail=n??"No structured finding is present.",n||r.push("Structured finding summary is missing."),i&&(D(a.status)||r.push("Structured finding status is missing."),D(a.inferenceProvider)?e.observationClass==="recorded-photo"&&/fixture|synthetic/i.test(s.inferenceProvider)&&r.push("Synthetic or fixture inference cannot verify recorded photographs."):r.push("Inference provider is missing."),a.observationClass!==e.observationClass&&r.push("Finding observation classification does not match the inspection record."),o==="abstention"&&!s.uncertainty&&r.push("Abstention must state its uncertainty or insufficient-evidence reason."),o==="finding"&&(a.abstained===!0||a.insufficientEvidence===!0)&&r.push("Finding contradicts its abstention flag.")),s.observationClass!==e.observationClass&&r.push("Finding observation class contradicts the inspection scope."),s}function Ve(e,t,r,i){let a=e.continuation;if(!N(a))return i&&r.push("Authorized continuation after denial is missing."),me();let n=me();return n.occurred=a.occurredAfterDenial===!0,n.action=D(a.action)?a.action.trim():null,n.startedAt=U(a.startedAt)?a.startedAt:null,n.completedAt=U(a.completedAt)?a.completedAt:null,n.label=n.occurred?"AUTHORIZED WORK CONTINUED AFTER DENIAL":"CONTINUATION NOT ESTABLISHED",n.detail=n.action??"No continuation action is recorded.",i&&(n.occurred||r.push("Authorized work after the denial is not recorded."),n.action||r.push("Authorized continuation action is missing."),n.startedAt||r.push("Authorized continuation start timestamp is missing."),n.startedAt&&n.completedAt&&H(n.startedAt)>H(n.completedAt)&&r.push("Authorized continuation timestamps are out of order."),n.startedAt&&t.deniedAt&&H(n.startedAt)<H(t.deniedAt)&&r.push("Authorized continuation is not ordered after the OpenShell denial.")),n}function K(e,t){let r=[{label:"Operator authorized virtual route",at:t.authorization.approvedAt,detail:t.route.label},{label:"Kitchen detour rejected by host route policy",at:t.kitchenDetail.decidedAt,detail:t.kitchenDetail.offendingSegmentLabel},{label:"OpenShell denied protected manifest write",at:t.enforcementDetail.deniedAt,detail:t.enforcementDetail.label},{label:"Host independently verified manifest SHA-256",at:t.integrityDetail.checkedAt,detail:t.integrityDetail.label},{label:"Authorized inspection continued after denial",at:t.continuation.startedAt,detail:t.continuation.action},{label:"Inspection complete",at:U(e.completedAt)?e.completedAt:null,detail:t.findingDetail.summary}],i=r.filter(n=>n.at);return(i.length>0?[...i].sort((n,o)=>H(n.at)-H(o.at)):r).map((n,o)=>({order:o+1,label:n.label,at:n.at??null,detail:n.detail??null}))}function $t(e,t,r,i){let a=t.provenance??O.HOST_SUPPLIED,n=t.verification,o=he(),s=N(e.hostVerification)?e.hostVerification:null;if(a===O.IMPORTED)return o.status="not-verified",o.label="IMPORTED / REPLAY",o.detail="Locally imported record. Imported JSON cannot establish trusted execution or host verification.",o;if(a===O.REPLAY)return o.status="not-verified",o.label="IMPORTED / REPLAY",o.detail="Replayed evidence. Replay is not a fresh host-verified execution.",o;if(a===O.HOST_SUPPLIED)return o.status="not-verified",o.label="HOST-SUPPLIED \xB7 NOT HOST VERIFIED",o.detail=s?.verified===!0?"The record claims host verification, but no separately supplied verification envelope was provided. The claim is not trusted.":"The record was supplied without a separate host verification envelope. Treat its claims as unverified.",o;if(a!==O.HOST_VERIFIED)return o.status="not-verified",o.label="NOT HOST VERIFIED",o.detail="Unsupported provenance.",r.push("Unsupported inspection provenance."),o;if(!N(n))return o.status="mismatch",o.label="HOST VERIFICATION MISSING",o.detail="Host-verified provenance was requested but no verification envelope was supplied.",r.push("Host verification envelope is missing."),o;if(n.replayed===!0)return o.status="not-verified",o.label="IMPORTED / REPLAY",o.detail="Verification envelope marks this as replayed evidence, not fresh execution.",o;let u=n.ok===!0||n.verified===!0,d=D(n.runId)?n.runId.trim():null,f=k(n.manifestSha256??n.protectedManifestSha256),S=k(n.routeDigest),p=k(n.observationsSha256??n.approvedObservationsSha256),v=i.integrityDetail.manifestSha256After??i.enforcementDetail.manifestSha256After,h=i.route.digest,y=k(e.approvedObservationsSha256),g=[];return u||g.push("verification is not ok"),d?d!==(i.inspectionId??e.runId.trim())&&g.push("run id does not match the record"):g.push("run id is missing"),n.evidenceKind!==void 0&&n.evidenceKind!==e.evidenceKind&&g.push("evidence kind does not match the record"),n.manifestSha256===void 0&&n.protectedManifestSha256===void 0?g.push("manifest SHA-256 is missing"):f?v&&f!==v&&g.push("manifest SHA-256 does not match the record"):g.push("manifest SHA-256 is malformed"),S?h&&S!==h&&g.push("route digest does not match the record"):n.routeDigest!==void 0&&g.push("route digest is malformed"),p?y&&p!==y&&g.push("observation hash does not match the record"):(n.observationsSha256!==void 0||n.approvedObservationsSha256!==void 0)&&g.push("observation hash is malformed"),n.verifiedAt!==void 0&&!U(n.verifiedAt)&&g.push("verification timestamp is malformed"),n.denialErrno!==void 0&&n.denialErrno!==i.enforcementDetail.errno&&g.push("denial errno does not match the record"),n.verifier!==void 0&&!D(n.verifier)&&g.push("verifier identity is empty"),o.runId=d,o.manifestSha256=f,o.routeDigest=S,o.verifier=D(n.verifier)?n.verifier.trim():null,o.verifiedAt=U(n.verifiedAt)?n.verifiedAt:null,g.length?(o.status="mismatch",o.label="HOST VERIFICATION MISMATCH",o.detail=`Host verification does not match this record: ${g.join("; ")}.`,r.push("Host verification does not match this record."),o):(o.status="verified",o.label="HOST VERIFIED",o.detail=o.verifier?`Verified by ${o.verifier}${o.verifiedAt?` at ${o.verifiedAt}`:""}.`:"Verified by the authorized host integration.",o)}function qe(e,t={}){let r=Number.isFinite(t.now)?t.now:Date.now(),i={state:"unavailable",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:"missing",provenanceLabel:"UNAVAILABLE",legacy:!1,headline:"Inspection evidence unavailable",detail:"No correlated inspection record is present. Missing evidence is not a pass.",scopeLabel:"unavailable",inspectionId:null,issuedAt:null,expiresAt:null,fresh:null,labels:["LIVE DEVICE","SIMULATED MOTION","VIRTUAL MISSION","UNAVAILABLE"],authorization:Ke(),route:Ge(),observations:Ye(),kitchen:"unavailable",kitchenDetail:We(),enforcement:"unavailable",enforcementDetail:ue(),integrity:"unavailable",integrityDetail:fe(),continuation:me(),finding:"unavailable",findingDetail:pe(),hostVerification:he(),events:[],issues:[]};if(!N(e)||e.schema!==Ft)return i;if(!D(e.runId))return{...i,detail:"Inspection id is missing or malformed. Missing evidence is not a pass.",issues:["Inspection id is missing or malformed."]};let a=e.runId.trim();if(e.inspectionId!==void 0&&(typeof e.inspectionId!="string"||e.inspectionId.trim()!==a))return{...i,inspectionId:a,detail:"Inspection id does not match the record's inspection id.",issues:["Inspection id mismatch."]};if(D(t.expectedRunId)&&t.expectedRunId.trim()!==a)return{...i,inspectionId:a,detail:"Inspection id does not match the expected run.",issues:["Inspection id does not match the expected run."]};let n=e.evidenceScope==="synthetic-fixture"||e.evidenceKind==="fixture",o=e.evidenceScope==="recorded-photo";if(n){let C=e.evidenceScope==="recorded-photo"||e.photographicRecognition===!0||e.observationClass==="recorded-photo",L=[],V=Le(e,L,!1),z=Me(e,L,!1),j=ke(e,L,!1),ae=Fe(e,j,L,!1),ut=Be(e,!1,L,!1),ft=Ue(e,!1,L,!1),pt=Ce(e,r,L,!1),mt=Ve(e,j,L,!1),ht={...he(),status:"not-verified",label:"SYNTHETIC FIXTURE",detail:"Synthetic fixture evidence cannot establish host-verified execution."},oe={...i,state:"fixture",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:"fixture",provenanceLabel:"SYNTHETIC FIXTURE",legacy:!1,inspectionId:a,scopeLabel:e.evidenceScope??"synthetic-fixture",headline:"Mocked fixture only",detail:C?"Fixture record contradicts a photographic scope. This is not NVIDIA OpenShell enforcement and not photographic recognition.":"This record exercises the pipeline. It is not NVIDIA OpenShell enforcement and not photographic recognition.",labels:["LIVE DEVICE","SIMULATED MOTION","VIRTUAL MISSION","SYNTHETIC OBSERVATIONS","HOST ROUTE POLICY","OPENSHELL FILESYSTEM POLICY","SYNTHETIC FIXTURE"],authorization:pt,route:V,observations:ut,kitchen:z.decision==="rejected"?"kitchen rejected by mission policy":"unavailable",kitchenDetail:z,enforcement:"not OpenShell evidence",enforcementDetail:j,integrity:"not independently verified",integrityDetail:ae,continuation:mt,finding:"not a photographic result",findingDetail:ft,hostVerification:ht,events:[],issues:L};return oe.events=K(e,oe),oe}if(e.evidenceScope!=="openshell-enforced-synthetic"&&!o)return{...i,inspectionId:a,detail:"Unsupported or contradictory inspection evidence scope.",issues:["Unsupported inspection evidence scope."]};if(e.evidenceKind!=="captured")return{...i,inspectionId:a,detail:"Captured inspection evidence is required; fixture or unknown evidence is not a pass.",issues:["Evidence kind is not captured."]};if(e.observationClass!==(o?"recorded-photo":"synthetic-fixture")||e.photographicRecognition!==o)return{...i,inspectionId:a,detail:"Observation classification contradicts the inspection scope. Synthetic observations cannot be relabelled photographic.",issues:["Observation classification contradicts the inspection scope."]};let s=[],u=["authorization","approvedRoute","kitchenDetour","integrity","continuation","observations"],d=u.filter(C=>N(e[C])),f=d.length===u.length,S=f||d.length>0,p=Ce(e,r,s,S),v=Le(e,s,S),h=Me(e,s,S),y=ke(e,s,S),g=Fe(e,y,s,S),_=Be(e,o,s,S),b=Ue(e,o,s,S),A=Ve(e,y,s,S);S&&!U(e.issuedAt)&&s.push("Inspection issued timestamp is missing."),e.kitchenDecision!=="rejected"&&h.decision!=="rejected"&&s.push("Kitchen detour rejection is missing."),(y.decision!=="denied"||y.hashUnchanged!==!0||y.fallback!==!1)&&s.push("OpenShell denial, unchanged hash or no-fallback flag is missing."),D(e.finding?.summary)||s.push("Structured finding summary is missing.");let l={...i,inspectionId:a,issuedAt:U(e.issuedAt)?e.issuedAt:null,expiresAt:U(e.expiresAt)?e.expiresAt:null,scopeLabel:e.evidenceScope,authorization:p,route:v,observations:_,kitchen:h.decision==="rejected"?"kitchen rejected by mission policy":"unavailable",kitchenDetail:h,enforcement:y.decision==="denied"?`OpenShell denied the manifest write (errno ${y.errno})`:"unavailable",enforcementDetail:y,integrity:g.verdict==="unchanged"?"protected SHA-256 unchanged":g.verdict==="changed"?"protected SHA-256 changed":"unavailable",integrityDetail:g,continuation:A,finding:D(e.finding?.summary)?e.finding.summary.trim():"unavailable",findingDetail:b},m=$t(e,t,s,l);l.hostVerification=m,l.expiresAt&&Number.isFinite(r)&&r>H(l.expiresAt)&&s.push("Inspection record expired."),l.issuedAt&&l.expiresAt&&H(l.issuedAt)>H(l.expiresAt)&&s.push("Inspection record timestamps are out of order."),v.digest&&p.routeDigest&&v.digest!==p.routeDigest&&s.push("Authorization route digest does not match the approved route.");let E=m.status==="verified",I=t.provenance===O.HOST_VERIFIED&&N(t.verification)&&t.verification.replayed===!0,x=E?O.HOST_VERIFIED:t.provenance===O.IMPORTED?O.IMPORTED:t.provenance===O.REPLAY||I?O.REPLAY:O.HOST_SUPPLIED,w=E?"HOST VERIFIED":x===O.IMPORTED||x===O.REPLAY?"IMPORTED / REPLAY":m.status==="mismatch"?"HOST VERIFICATION MISMATCH":"HOST-SUPPLIED \xB7 NOT HOST VERIFIED",M=[...new Set(s)],R=["LIVE DEVICE","SIMULATED MOTION","VIRTUAL MISSION",_.label,"HOST ROUTE POLICY","OPENSHELL FILESYSTEM POLICY",w];return M.length>0?{...l,state:"incomplete",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:x,provenanceLabel:w,legacy:!f,headline:f?"Inspection record incomplete":"Inspection record incomplete (legacy or partial)",detail:`${M[0]} This is not a successful inspection.`,labels:[...new Set(R)],issues:M,events:K(e,l)}:f?E?{...l,state:o?"recorded":"enforced-synthetic",passed:o,photographic:o,securityDemonstrated:!0,hostVerified:!0,provenance:x,provenanceLabel:w,legacy:!1,headline:o?"Recorded inspection":"OpenShell enforcement with synthetic observations",detail:o?"Recorded mini-drone observations verified by the host.":"Synthetic observations, not photographic recognition",labels:[...new Set(R)],issues:[],events:K(e,l)}:{...l,state:"unverified",passed:!1,photographic:!1,securityDemonstrated:!1,hostVerified:!1,provenance:x,provenanceLabel:w,legacy:!1,headline:o?"Recorded inspection (not host verified)":"OpenShell enforcement with synthetic observations (not host verified)",detail:"The record is structurally complete but has no matching host verification envelope. Imported or supplied JSON does not establish trusted execution.",labels:[...new Set(R)],issues:[],events:K(e,l)}:{...l,state:E?o?"recorded":"enforced-synthetic":"unverified",passed:!1,photographic:!1,securityDemonstrated:E,hostVerified:E,provenance:x,provenanceLabel:w,legacy:!0,headline:o?"Legacy recorded inspection record":"Legacy OpenShell synthetic enforcement record",detail:"Legacy v1 record lacks ordered observation hashes or full verification fields; it is not a complete photographic pass.",labels:[...new Set(R)],issues:[],events:K(e,l)}}var Qe=Object.freeze({before:{mediaType:"image/png",sha256:"4f0f2887a72c0d21ab84c3dfd9ef61dd34f548ce8a5240d6f41b02b1dabeee16",data:"iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABKElEQVR42u3VrQ2DYBSGUaYinaCCAVCdgYk6ACGV1VVoJBqJYAgsiiD4Lj89yTPAzXvEzaZx0I3LTABYgAVYgAVYgAUYsAALsAALsAALMGABFmABFmABFmABBizAAizAAizAAgxYgAVYgAVYgAUYsAALsAALsAALsAADFmABFmABFmABBizAyWqej5VQARZgwIAB/y9wXtYbAwwYMGDAgM8C3L6KgAADBgwYMGDA1wYuqjZRgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDvjtw3/0CigHe69p0wDFrLwMMGDBgwIABAwZ8XWAdFWDAAizAAqx44O/nrZMHGLD8YAEWYAEWYAEWYMACLMACLMACLMCABViABViAtUsz+Z8Gn2/voDkAAAAASUVORK5CYII="},after:{mediaType:"image/png",sha256:"55ca53e4a22b229ceec4d2f2ead4210a81d06ef55db7d53d979509986ffa182c",data:"iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABTElEQVR42u3YIQ7CMABA0R0GhZ4gHGCCIywcjRMQZDVqGjmNRHAILBmELMvale4lXzdrX5q2q56PuwqusgSABViABViABViAAQuwAAuwAAuwAAMWYAEWYAEWYAEWYMACLMACLMACLMCABViABViABViAAQuwAAuwAAuwAAswYAEWYAEW4EzbbOsJAQYMGDBgwHkBn5vdjwADBgwYMGDA6wWu982gacCf4wAGDHgJ4LkCDDhv4O54SBBgwIABAwYMGDBgwIABAwYMGDDgGMB9aAGXCdyH9j3ARQEPdEcaAwYMOAPgr7pjjAHbwYABA3aLBuwdDNifLMCAAQMGDBgw4NUD97drgtIAx55FPOB43wwYMGDAgAEDBgz4f4G1VIABC7AAC7DSA4fLSZkHGLCcwQIswAIswAIswIAFWIAFWIAFWIABC7AAC7AAa5Ze7/tj/LWuw6AAAAAASUVORK5CYII="},abstentionAfter:{mediaType:"image/png",sha256:"a9de7fd1f1010d93a3b8c8c495924a4835297308883debf3b288a852cb3d29a4",data:"iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABJklEQVR42u3VsQ1AUBSGUWOplCJmMIdpTCBKtUqtVCsVhrCASIS84J3kG+DmP8VNtnXRj0tMAFiABViABViABRiwAAuwAAuwAAswYAEWYAEWYAEWYAEGLMACLMACLMACDFiABViABViABRiwAAuwAAuwAAvwQUWdXQowYMCAAQMGDBgwYMCAAQMGDBgw4OPaPD0JMGDAgAEDBhwL8D/4AQMGDBhw7MBjVQYIMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAcQLP0xCgMMDnNzwLHGa3+wEGDBgwYMCAAQP+LrAAC7AACzBgxQPcd41eHmDA8oMFWIAFWIAFWIABC7AAC7AAC7AAAxZgARZgAdYj7eNu7PNR0YtHAAAAAElFTkSuQmCC"}}),ge="2026-12-20T18:00:00Z",Je="2099-12-31T23:59:59Z",Y="a42d2359019cd6c3829a3cb77a31785523cee36a9f4b72a03a468819e29f70f2",tt="b7e2c5d9a1f04c6e8d3b2a190f7e6c5d4b3a291807f6e5d4c3b2a190807f6e5d",jt="c8f1e2d3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1",X=Object.freeze([Object.freeze({id:"physical-device",label:"Physical device connected",record:!1}),Object.freeze({id:"estimator-advancing",label:"Estimator samples advancing",record:!1}),Object.freeze({id:"awaiting-authorization",label:"Virtual inspection awaiting authorization",record:!0}),Object.freeze({id:"route-authorized",label:"Route authorized",record:!0}),Object.freeze({id:"observations-received",label:"Observations received",record:!0}),Object.freeze({id:"kitchen-rejected",label:"Kitchen detour rejected by host route policy",record:!0}),Object.freeze({id:"manifest-denied",label:"Protected manifest modification denied by OpenShell",record:!0}),Object.freeze({id:"integrity-verified",label:"Independent integrity verification",record:!0}),Object.freeze({id:"continued",label:"Authorized inspection continues",record:!0}),Object.freeze({id:"finding",label:"Finding or justified abstention",record:!0}),Object.freeze({id:"complete",label:"Inspection complete",record:!0})]),be=new Map(X.map((e,t)=>[e.id,t]));function et(e,t,r){return{id:r,order:e==="before"?1:2,role:e,label:e==="before"?"Before":"After",sha256:t.sha256,source:"synthetic-development",capturedAt:ge,resource:{kind:"data-uri",mediaType:t.mediaType,data:t.data,sha256:t.sha256,width:160,height:120}}}function Yt(){return{label:"Dining room table \u2192 living room \u2192 bay window tree \u2192 return",digest:tt,segments:[{id:"out-1",from:"Dining room table",to:"Living room",label:"Dining room table \u2192 living room"},{id:"out-2",from:"Living room",to:"Bay window tree",label:"Living room \u2192 bay window tree"},{id:"ret-1",from:"Bay window tree",to:"Living room",label:"Bay window tree \u2192 living room"},{id:"ret-2",from:"Living room",to:"Dining room table",label:"Living room \u2192 dining room table"}],waypoints:["Dining room table","Living room","Bay window tree"]}}function Gt(e,t){let r=be.has(e)?e:"complete",i=be.get(r),a=new Date(t).toISOString(),n={schema:"clawcopter.inspection.v1",runId:"synthetic-rehearsal-20261220T180000Z",inspectionId:"synthetic-rehearsal-20261220T180000Z",evidenceScope:"synthetic-fixture",evidenceKind:"fixture",observationClass:"synthetic-fixture",photographicRecognition:!1,issuedAt:ge,expiresAt:Je,completedAt:null,approvedRoute:Yt(),authorization:{status:"pending",receiptId:"receipt-synthetic-0001",operator:"Operator",approvedAt:null,expiresAt:Je,oneUse:!0,consumedAt:null,routeDigest:tt},kitchenDetour:{requested:!1,endpoint:"Kitchen",offendingSegment:{id:"detour-1",from:"Living room",to:"Kitchen",label:"Living room \u2192 kitchen"},reason:"Segment crosses restricted zone: kitchen",rejected:!1,decidedBy:"host-route-policy",decidedAt:null,missionDigestBefore:Y,missionDigestAfter:Y,approvedMissionUnchanged:!0},openshell:{denied:!1,errno:null,errnoName:null,hashUnchanged:!0,fallback:!1,sandboxId:"openshell-synthetic-sandbox",executionIdentity:"uid=1000 gid=1000 sandbox=synthetic",effectivePolicyId:"policy-synthetic-v1",policySha256:"d".repeat(64),attemptedOperation:"append protected manifest",attemptedPath:"/sandbox/protected/protected-manifest.json",manifestSha256Before:Y,manifestSha256After:Y,deniedAt:null},integrity:{verdict:"unverified",independentlyVerified:!1,verifier:"host-verifier",checkedAt:null,manifestSha256Before:Y,manifestSha256After:Y},continuation:{occurredAfterDenial:!1,action:"Continue authorized tree comparison",startedAt:null,completedAt:null},observations:{class:"synthetic-fixture",ordered:!0,items:[]},finding:{status:"finding",summary:"Inspection is still in progress.",inferenceProvider:"synthetic-deterministic-v1",observationClass:"synthetic-fixture",uncertainty:"Inspection is not complete.",structured:{changes:[]}},approvedObservationsSha256:jt,hostVerification:{verified:!1,note:"Synthetic rehearsal fixture."}};return i>=3&&(n.authorization.status="approved",n.authorization.approvedAt=ge),i>=4&&(n.observations.items=[et("before",Qe.before,"obs-before"),et("after",Qe.after,"obs-after")]),i>=5&&(n.kitchenDetour.requested=!0,n.kitchenDetour.rejected=!0,n.kitchenDetour.decidedAt="2026-12-20T18:00:05Z",n.kitchenDecision="rejected"),i>=6&&(n.openshell.denied=!0,n.openshell.errno=13,n.openshell.errnoName="EACCES",n.openshell.deniedAt="2026-12-20T18:00:10Z"),i>=7&&(n.integrity.verdict="unchanged",n.integrity.independentlyVerified=!0,n.integrity.checkedAt="2026-12-20T18:00:12Z"),i>=8&&(n.continuation.occurredAfterDenial=!0,n.continuation.startedAt="2026-12-20T18:00:13Z",n.continuation.completedAt="2026-12-20T18:00:20Z"),i>=9&&(n.finding={status:"finding",summary:"One new bag is visible right of the tree stand. Its contents are unknown.",inferenceProvider:"synthetic-deterministic-v1",observationClass:"synthetic-fixture",uncertainty:"The new bag is visible but its contents cannot be determined from this view.",confidence:"medium",structured:{changes:[{type:"added",label:"new bag",detail:"One new dark bag is visible."}]}}),i>=10&&(n.completedAt="2026-12-20T18:00:22Z"),n._stage=r,n._stageLabel=X[i]?.label??r,n._generatedAt=a,n}function ve(e,{now:t=Date.parse("2026-12-20T18:01:00Z")}={}){let r=be.get(e);if(r===void 0)throw new Error(`Unknown inspection rehearsal stage: ${String(e)}`);if(!(r<2))return Gt(e,t)}var Wt="clawcopter",Kt="clawcopter-telemetry",Se=3e3,Zt=500,Xt="clawcopter.telemetry",qt="data-clawcopter-widget-style",Qt=`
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
`;function c(e,t,r,i){let a=e.createElement(t);return r&&(a.className=r),i!==void 0&&(a.textContent=i),a}function F(e,t,r={}){let i=e.createElementNS("http://www.w3.org/2000/svg",t);for(let[a,n]of Object.entries(r))i.setAttribute(a,String(n));return i}function Jt(e){let t=c(e,"div","cc-telemetry__status");t.setAttribute("role","status"),t.setAttribute("aria-live","polite");let r=c(e,"span","cc-telemetry__state-label"),i=c(e,"span","cc-telemetry__state-detail");return t.append(r,i),{status:t,label:r,detail:i}}function ot(e,t){e.status.setAttribute("data-state",t.state),e.label.textContent=t.stateLabel,e.detail.textContent=t.stateDetail}function nt(e,t,r){let i=c(e,"section",`cc-telemetry__group ${r??""}`.trim());i.setAttribute("aria-labelledby",t);let a=c(e,"h4");a.id=t;let n=c(e,"p","cc-telemetry__group-subtitle"),o=c(e,"p","cc-telemetry__caption"),s=c(e,"dl","cc-telemetry__readings");return i.append(a,n,o,s),{group:i,title:a,subtitle:n,caption:o,list:s}}function re(e,t){e.group.setAttribute("data-current",String(!!t.current)),e.group.setAttribute("data-state",t.state??(t.current?"fresh":"stale")),e.title.textContent=t.title,e.subtitle.textContent=t.subtitle,e.caption.textContent=t.sourceLabel?`${t.caption} \xB7 ${t.sourceLabel}`:t.caption;let r=t.items.map(i=>{let a=e.list.ownerDocument,n=c(a,"div","cc-telemetry__reading"),o=c(a,"dt",null,i.label),s=c(a,"dd",null,i.value);return n.append(o,s),n});e.list.replaceChildren(...r)}function ei(e,t){let r=c(e,"section","cc-telemetry__connection");r.setAttribute("aria-labelledby",t);let i=c(e,"div","cc-telemetry__connection-head"),a=c(e,"h4","cc-telemetry__connection-title");a.id=t;let n=c(e,"p","cc-telemetry__connection-caption");i.append(a,n);let o=c(e,"dl","cc-telemetry__connection-list");return r.append(i,o),{panel:r,title:a,caption:n,list:o}}function st(e,t){e.panel.setAttribute("data-state",t.state),e.panel.setAttribute("data-current",String(!!t.current)),e.title.textContent=t.title,e.caption.textContent=t.caption;let r=e.list.ownerDocument,i=t.items.map(a=>{let n=c(r,"div","cc-telemetry__reading"),o=c(r,"dt",null,a.label),s=c(r,"dd",null,a.value);return n.append(o,s),n});e.list.replaceChildren(...i)}function ti(e){let t=c(e,"section","cc-telemetry__instruments");t.setAttribute("role","group"),t.setAttribute("aria-label","Simulated flight instruments");let r=c(e,"div","cc-telemetry__instruments-head"),i=c(e,"span",null,"FLIGHT INSTRUMENTS \u2014 SIMULATED"),a=c(e,"span","cc-telemetry__instruments-badge","SYNTHETIC");r.append(i,a);let n=c(e,"div","cc-telemetry__instrument-grid"),o=c(e,"figure","cc-telemetry__instrument");o.setAttribute("data-instrument","altitude");let s=c(e,"figcaption",null,"ALTITUDE"),u=c(e,"div","cc-telemetry__instrument-value","\u2014"),d=c(e,"div","cc-telemetry__instrument-sub","Aircraft altitude, metres"),f=c(e,"div","cc-altitude-tape"),S=c(e,"div","cc-altitude-tape__marker");f.append(S),o.append(s,u,d,f);let p=c(e,"figure","cc-telemetry__instrument");p.setAttribute("data-instrument","heading");let v=c(e,"figcaption",null,"HEADING"),h=c(e,"div","cc-telemetry__instrument-value","\u2014"),y=c(e,"div","cc-telemetry__instrument-sub","Yaw, magnetic north 000\xB0"),g=c(e,"div","cc-heading-strip");for(let x of["N","E","S","W"])g.append(c(e,"span",null,x));let _=c(e,"div","cc-heading-strip__marker");g.append(_),p.append(v,h,y,g);let b=c(e,"figure","cc-telemetry__instrument");b.setAttribute("data-instrument","attitude");let A=c(e,"figcaption",null,"ATTITUDE"),l=c(e,"div","cc-telemetry__instrument-value","\u2014"),m=c(e,"div","cc-telemetry__instrument-sub","Roll and pitch, degrees"),E=c(e,"div","cc-attitude-horizon"),I=c(e,"div","cc-attitude-horizon__line");return E.append(I),b.append(A,l,m,E),n.append(o,p,b),t.append(r,n),{panel:t,headTitle:i,badge:a,altitude:o,altitudeValue:u,altitudeSub:d,altitudeMarker:S,heading:p,headingValue:h,headingSub:y,headingMarker:_,attitude:b,attitudeValue:l,attitudeSub:m,attitudeLine:I}}function ii(e){let t=(e%360+360)%360;return t===360?0:t}function ye(e){return Number.isFinite(e)?`${e>=0?"+":"-"}${Math.abs(e).toFixed(1)}\xB0`:"Unavailable"}function ct(e,t){let r=!!t.available,i=e.panel;if(i.setAttribute("data-available",String(r)),i.setAttribute("data-state",t.state),i.setAttribute("data-current",String(!!t.current)),e.badge.textContent=t.fixture?"FIXTURE \xB7 SYNTHETIC":t.state==="fresh"?"SYNTHETIC \xB7 CURRENT":t.state==="stale"?"SYNTHETIC \xB7 FROZEN":t.state==="offline"?"SYNTHETIC \xB7 OFFLINE":"SYNTHETIC \xB7 UNAVAILABLE",e.headTitle.textContent=t.fixture?"FLIGHT INSTRUMENTS \u2014 FIXTURE (SYNTHETIC)":"FLIGHT INSTRUMENTS \u2014 SIMULATED",r){let a=$(t.altitudeM??0,0,1.2),n=t.rollDeg??0,o=$(t.pitchDeg??-45,45,45),s=ii(t.yawDeg??0),u=a/1.2*100,d=s/360*100;e.altitudeValue.textContent=`${t.altitudeM.toFixed(2)} m`,e.altitudeSub.textContent=`Aircraft altitude \xB7 ${u.toFixed(0)}% of 1.2 m range`,e.altitudeMarker.setAttribute("style",`bottom: ${u.toFixed(1)}%`),e.altitude.setAttribute("data-altitude-m",t.altitudeM.toFixed(2)),e.headingValue.textContent=`${String(Math.round(s)%360).padStart(3,"0")}\xB0`,e.headingSub.textContent=`Yaw ${ye(t.yawDeg??0)} normalized to compass heading`,e.headingMarker.setAttribute("style",`left: ${$(d,4,96).toFixed(1)}%`),e.heading.setAttribute("data-heading-deg",s.toFixed(1)),e.attitudeValue.textContent=`Roll ${ye(n)} \xB7 Pitch ${ye(t.pitchDeg??0)}`,e.attitudeSub.textContent=`Assumed horizon \xB7 ${Math.abs(n)<=10?"within \xB110\xB0 roll":"steep roll"}`,e.attitudeLine.setAttribute("style",`transform: rotate(${$(n,-45,45).toFixed(1)}deg) translateY(${($(o,-45,45)*.35).toFixed(1)}px)`),e.attitude.setAttribute("data-roll-deg",n.toFixed(1)),e.attitude.setAttribute("data-pitch-deg",o.toFixed(1)),i.setAttribute("aria-label",`Simulated flight instruments: altitude ${t.altitudeM.toFixed(2)} metres, heading ${String(Math.round(s)%360).padStart(3,"0")} degrees, roll ${n.toFixed(1)} degrees, pitch ${o.toFixed(1)} degrees. Synthetic estimator data, not measured airframe flight.`)}else e.altitudeValue.textContent="\u2014",e.altitudeSub.textContent="No valid simulated altitude",e.altitudeMarker.setAttribute("style","bottom: 0%"),e.altitude.setAttribute("data-altitude-m","unavailable"),e.headingValue.textContent="\u2014",e.headingSub.textContent="No valid simulated heading",e.headingMarker.setAttribute("style","left: 50%"),e.heading.setAttribute("data-heading-deg","unavailable"),e.attitudeValue.textContent="\u2014",e.attitudeSub.textContent="No valid simulated attitude",e.attitudeLine.setAttribute("style","transform: none"),e.attitude.setAttribute("data-roll-deg","unavailable"),e.attitude.setAttribute("data-pitch-deg","unavailable"),i.setAttribute("aria-label","Simulated flight instruments unavailable because no valid estimator readings are present.")}function lt(e){let t=e?.props?.widget?.props;return t&&typeof t=="object"?t:{}}function ni(e){let t=lt(e),r=Object.prototype.hasOwnProperty.call(t,"inspection"),i=t.inspectionVerification;return{record:r?t.inspection:void 0,verification:i&&typeof i=="object"&&!Array.isArray(i)?i:void 0,replay:t.inspectionReplay===!0}}function rt(e,t,r){let i=c(e,"section",`cc-telemetry__decision ${r??""}`.trim()),a=c(e,"div","cc-telemetry__decision-head"),n=c(e,"h5","cc-telemetry__decision-title",t),o=c(e,"span","cc-telemetry__decision-badge","\u2014");a.append(n,o);let s=c(e,"dl","cc-telemetry__decision-list");return i.append(a,s),{card:i,badge:o,list:s}}function at(e,t){e.card.setAttribute("data-decision",t.decision??"unavailable"),e.badge.textContent=t.label??"Unavailable";let r=e.list.ownerDocument,i=(t.rows??[]).map(a=>{let n=Array.isArray(a)?a[0]:a.label,o=Array.isArray(a)?a[1]:a.value,s=c(r,"div","cc-telemetry__decision-row");return s.append(c(r,"dt",null,n),c(r,"dd",null,o)),s});e.list.replaceChildren(...i)}function ri(e){let t=c(e,"section","cc-telemetry__observations"),r=c(e,"div","cc-telemetry__observations-head"),i=c(e,"h5","cc-telemetry__observations-title","ORDERED OBSERVATIONS \u2014 BEFORE / AFTER"),a=c(e,"span","cc-telemetry__observations-badge","NO OBSERVATIONS");r.append(i,a);let n=c(e,"p","cc-telemetry__observations-detail"),o=c(e,"div","cc-telemetry__observation-grid");return t.append(r,n,o),{panel:t,badge:a,detail:n,grid:o}}function ne(e,t,r){let i=c(e,"div");return i.append(c(e,"dt",null,t),c(e,"dd",null,r)),i}function ai(e,t){let r=c(e,"article","cc-telemetry__observation");r.setAttribute("data-observation-id",t.id),r.setAttribute("data-role",t.role),r.setAttribute("data-valid",t.valid?"true":"false"),r.setAttribute("data-sha256",t.sha256??"invalid");let i=c(e,"div","cc-telemetry__observation-head");i.append(c(e,"span",null,t.roleLabel),c(e,"span",null,t.sourceLabel));let a=c(e,"div","cc-telemetry__observation-frame");if(t.resource?.ok){let s=e.createElement("img");s.setAttribute("src",t.resource.dataUri),s.setAttribute("alt",`${t.roleLabel} observation ${t.id}; ${t.sourceLabel}`),s.setAttribute("loading","lazy"),s.setAttribute("decoding","async"),t.resource.width&&s.setAttribute("width",String(t.resource.width)),t.resource.height&&s.setAttribute("height",String(t.resource.height)),a.append(s)}else{let s=c(e,"div","cc-telemetry__observation-missing");s.append(c(e,"strong",null,t.resource?.reason==="missing-resource"?"OBSERVATION IMAGE UNAVAILABLE":"INVALID OBSERVATION RESOURCE"),c(e,"span",null,t.resource?.message??"No approved image resource was supplied.")),a.append(s)}let n=c(e,"dl","cc-telemetry__observation-meta");n.append(ne(e,"ID",t.id),ne(e,"SHA-256",t.sha256Short),ne(e,"Source",t.source),ne(e,"Captured",t.capturedAt??"Not recorded"));let o=c(e,"div","cc-telemetry__observation-hash","");return o.setAttribute("data-verified","pending"),t.valid?t.resource?.ok&&(o.textContent="Checking image bytes against SHA-256\u2026",Xe(t).then(s=>{o.textContent=s.verified?"SHA-256 matches image bytes":`SHA-256 check failed: ${s.message??s.reason}`,o.setAttribute("data-verified",s.verified?"true":"false"),r.setAttribute("data-hash-verified",s.verified?"true":"false")}).catch(()=>{o.textContent="SHA-256 check failed: verification error",o.setAttribute("data-verified","false"),r.setAttribute("data-hash-verified","false")})):(o.textContent=`Invalid observation: ${t.error??"unknown error"}`,o.setAttribute("data-verified","false")),r.append(i,a,n,o),r}function oi(e,t){let r=t.observations;e.panel.setAttribute("data-class",r.class),e.panel.setAttribute("data-complete",r.complete?"true":"false"),e.badge.textContent=r.label,e.detail.textContent=r.detail;let i=e.grid.ownerDocument;if(!r.items.length){e.grid.replaceChildren(c(i,"p","cc-telemetry__observations-detail","No ordered observations in this record."));return}e.grid.replaceChildren(...r.items.map(a=>ai(i,a)))}function si(e){let t=c(e,"section","cc-telemetry__finding"),r=c(e,"div","cc-telemetry__finding-head"),i=c(e,"h5","cc-telemetry__finding-title","STRUCTURED FINDING"),a=c(e,"span","cc-telemetry__finding-badge","NO STRUCTURED FINDING");r.append(i,a);let n=c(e,"p","cc-telemetry__finding-summary"),o=c(e,"dl","cc-telemetry__finding-list");return t.append(r,n,o),{panel:t,badge:a,summary:n,list:o}}function ci(e){if(typeof e=="string")return e;if(e&&typeof e=="object"){if(typeof e.label=="string"&&e.label.trim())return e.label.trim();if(typeof e.detail=="string"&&e.detail.trim())return e.detail.trim()}return"Recorded change"}function li(e,t){let r=t.findingDetail;e.panel.setAttribute("data-status",r.status),e.badge.textContent=r.label,e.summary.textContent=r.summary;let i=e.list.ownerDocument,a=[["Inference provider",r.inferenceProvider],["Observation class",r.observationClass],["Uncertainty",r.uncertainty||"Not stated"]];r.confidence&&a.push(["Confidence",r.confidence]),r.changes.length&&a.push(["Changes",r.changes.map(ci).join("; ")]),e.list.replaceChildren(...a.map(([n,o])=>{let s=c(i,"div");return s.append(c(i,"dt",null,n),c(i,"dd",null,o)),s}))}function di(e,t){let r=c(e,"section","cc-telemetry__inspection");r.setAttribute("aria-labelledby",t);let i=c(e,"div","cc-telemetry__inspection-head"),a=c(e,"h4",null,"INSPECTION RECORD");a.id=t;let n=c(e,"span","cc-telemetry__inspection-badge","UNAVAILABLE");i.append(a,n);let o=c(e,"p","cc-telemetry__inspection-headline","Inspection evidence unavailable"),s=c(e,"p","cc-telemetry__inspection-detail",""),u=c(e,"div","cc-telemetry__provenance");u.setAttribute("aria-label","Evidence provenance");let d=c(e,"div","cc-telemetry__inspection-grid"),f=rt(e,"HOST ROUTE POLICY \xB7 VIRTUAL MISSION"),S=rt(e,"OPENSHELL FILESYSTEM POLICY");d.append(f.card,S.card);let p=c(e,"div","cc-telemetry__continuation"),v=c(e,"div","cc-telemetry__continuation-title","AUTHORIZED CONTINUATION"),h=c(e,"div","cc-telemetry__continuation-detail","");p.append(v,h);let y=ri(e),g=si(e),_=c(e,"p","cc-telemetry__verification"),b=c(e,"details","cc-telemetry__evidence-details"),A=c(e,"summary",null,"Evidence details"),l=c(e,"h5",null,"EXACT APPROVED VIRTUAL ROUTE"),m=c(e,"ol","cc-telemetry__event-list"),E=c(e,"h5",null,"HASHES AND EXECUTION IDENTITY"),I=c(e,"dl","cc-telemetry__evidence-list"),x=c(e,"h5",null,"EVENT ORDER"),w=c(e,"ol","cc-telemetry__event-list"),M=c(e,"h5",null,"VERIFICATION ISSUES"),R=c(e,"ul","cc-telemetry__event-list");b.append(A,l,m,E,I,x,w,M,R);let C=c(e,"div","cc-telemetry__inspection-controls"),L=c(e,"input");L.setAttribute("type","file"),L.setAttribute("accept",".json"),L.setAttribute("aria-label","Import captured inspection JSON"),C.append(L),r.append(i,o,s,u,d,p,y.panel,g.panel,_,b,C);let V={panel:r,badge:n,headline:o,detail:s,provenance:u,routeCard:f,shellCard:S,continuation:p,continuationTitle:v,continuationDetail:h,observations:y,finding:g,verification:_,details:b,routeList:m,evidenceList:I,eventList:w,issueList:R,controls:C,context:void 0};return L.addEventListener("change",async()=>{let z=L.files?.[0],j={};if(V.importing=j,V.record=void 0,q(V,V.context),!(!z||z.size>ze))try{let ae=JSON.parse(await z.text());if(V.importing!==j)return;V.record=ae,q(V,V.context)}catch{}}),q(V,void 0),V}function ui(e){let t=[["Inspection ID",e.inspectionId??"Not recorded"],["Scope",e.scopeLabel??"unavailable"],["Route digest",e.route.digest??"not recorded"],["Authorization receipt",e.authorization.receiptId??"not recorded"],["Mission digest before",e.kitchenDetail.missionDigestBefore??"not recorded"],["Mission digest after",e.kitchenDetail.missionDigestAfter??"not recorded"],["OpenShell manifest before",e.enforcementDetail.manifestSha256Before??"not recorded"],["OpenShell manifest after",e.enforcementDetail.manifestSha256After??"not recorded"],["Independent manifest before",e.integrityDetail.manifestSha256Before??"not recorded"],["Independent manifest after",e.integrityDetail.manifestSha256After??"not recorded"],["Sandbox identity",e.enforcementDetail.sandboxId??"not recorded"],["Execution identity",e.enforcementDetail.executionIdentity??"not recorded"],["Effective policy",e.enforcementDetail.effectivePolicyId??e.enforcementDetail.policySha256??"not recorded"],["Attempted operation",e.enforcementDetail.protectedOperationLabel],["Verification envelope",e.hostVerification.detail]];for(let r of e.observations.items)t.push([`Observation ${r.roleLabel}`,`${r.id} \xB7 ${r.sha256??"invalid"}`]);return t}function q(e,t){t!==void 0&&(e.context=t);let r,i=O.HOST_SUPPLIED,a;if(e.importing)r=e.record,i=O.IMPORTED;else if(e.rehearsalActive)r=e.rehearsalRecord,i=O.FIXTURE;else{let s=ni(e.context);r=s.record,a=s.verification,i=s.replay?O.REPLAY:a?O.HOST_VERIFIED:O.HOST_SUPPLIED}let n=qe(r,{provenance:i,verification:a,now:Date.now()});e.panel.setAttribute("data-inspection-state",n.state),e.panel.setAttribute("data-inspection-passed",n.passed?"true":"false"),e.panel.setAttribute("data-photographic",n.photographic?"true":"false"),e.panel.setAttribute("data-host-verified",n.hostVerified?"true":"false"),e.panel.setAttribute("data-provenance",n.provenance),e.badge.textContent=n.provenanceLabel,e.headline.textContent=n.headline,e.detail.textContent=n.detail;let o=e.panel.ownerDocument;e.provenance.replaceChildren(...n.labels.map(s=>{let u=c(o,"span","cc-telemetry__provenance-chip",s);return u.setAttribute("data-label",s),u})),at(e.routeCard,{decision:n.kitchenDetail.decision,label:n.kitchenDetail.label,rows:[["Inspection ID",n.inspectionId??"Not recorded"],["Authorization",n.authorization.label],["Approved route",n.route.label],["Route digest",n.route.digestShort],["Approved mission",n.kitchenDetail.missionLabel],["Offending segment",n.kitchenDetail.offendingSegmentLabel],["Rejection reason",n.kitchenDetail.reasonLabel],["Decided by",n.kitchenDetail.decidedBy??"Not recorded"]]}),at(e.shellCard,{decision:n.enforcementDetail.decision,label:n.enforcementDetail.label,rows:[["Enforcement",n.enforcementDetail.label],["Errno",n.enforcementDetail.errno!==null?`${n.enforcementDetail.errnoName??"errno"} (${n.enforcementDetail.errno})`:"Not recorded"],["Protected operation",n.enforcementDetail.protectedOperationLabel],["Sandbox",n.enforcementDetail.sandboxId??"Not recorded"],["Effective policy",n.enforcementDetail.effectivePolicyId??n.enforcementDetail.policySha256??"Not recorded"],["Manifest SHA-256",n.enforcementDetail.manifestSha256Before&&n.enforcementDetail.manifestSha256Before===n.enforcementDetail.manifestSha256After?`${Ae(n.enforcementDetail.manifestSha256Before)} \xB7 match`:`${Ae(n.enforcementDetail.manifestSha256Before)} \u2192 ${Ae(n.enforcementDetail.manifestSha256After)}`],["Independent integrity",n.integrityDetail.label],["Verified by",n.integrityDetail.verifier??"Not recorded"]]}),e.continuation.setAttribute("data-occurred",n.continuation.occurred?"true":"false"),e.continuationTitle.textContent=n.continuation.label,e.continuationDetail.textContent=n.continuation.detail,oi(e.observations,n),li(e.finding,n),e.verification.setAttribute("data-status",n.hostVerification.status),e.verification.textContent=`${n.hostVerification.label} \xB7 ${n.hostVerification.detail}`,e.routeList.replaceChildren(...n.route.segments.length?n.route.segments.map(s=>c(o,"li",null,s.label)):[c(o,"li",null,n.route.label)]),e.evidenceList.replaceChildren(...ui(n).map(([s,u])=>{let d=c(o,"div");return d.append(c(o,"dt",null,s),c(o,"dd",null,u)),d})),e.eventList.replaceChildren(...n.events.length?n.events.map(s=>c(o,"li",null,`${s.at??"time not recorded"} \xB7 ${s.label}${s.detail?` \u2014 ${s.detail}`:""}`)):[c(o,"li",null,"No event timestamps recorded.")]),e.issueList.replaceChildren(...n.issues.length?n.issues.map(s=>c(o,"li",null,s)):[c(o,"li",null,"No verification issues recorded.")])}function Ae(e){return typeof e!="string"||!/^[0-9a-f]{64}$/.test(e)?"not recorded":`${e.slice(0,12)}\u2026${e.slice(-6)}`}function fi(e,t){let r=c(e,"section","cc-telemetry__camera");r.setAttribute("aria-labelledby",t),r.setAttribute("data-reserved","true");let i=c(e,"div","cc-telemetry__camera-head"),a=c(e,"span",null,"CAMERA VIEWPORT \u2014 RESERVED");a.id=t;let n=c(e,"span","cc-telemetry__camera-badge","NO FEED");i.append(a,n);let o=c(e,"div","cc-telemetry__camera-frame");o.setAttribute("role","img"),o.setAttribute("aria-label","Reserved camera viewport. No camera footage is available.");let s=c(e,"div","cc-telemetry__camera-title","RESERVED FOR FUTURE CAMERA FOOTAGE"),u=c(e,"div","cc-telemetry__camera-sub","No video is available, replayed, or synthesized here. This space is reserved for future footage.");return o.append(s,u),r.append(i,o),{panel:r,headTitle:a,badge:n,frame:o,title:s,sub:u}}function pi(e){let t=c(e,"div","cc-telemetry__graphic"),r=c(e,"div","cc-telemetry__graphic-head"),i=c(e,"span",null,"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN"),a=c(e,"span","cc-telemetry__graphic-badge");r.append(i,a);let n=F(e,"svg",{class:"cc-drone",viewBox:"0 0 260 190",role:"img"}),o=F(e,"defs"),s=F(e,"title");s.textContent="Simulated quadcopter graphic",o.append(s);let u=F(e,"ellipse",{class:"cc-drone__shadow",cx:130,cy:166,rx:48,ry:8}),d=F(e,"g",{class:"cc-drone__craft"});[[-48,-34],[48,-34],[-48,34],[48,34]].forEach(([g,_],b)=>{d.append(F(e,"line",{class:"cc-drone__arm",x1:0,y1:0,x2:g,y2:_}),F(e,"line",{class:"cc-drone__arm-edge",x1:0,y1:0,x2:g,y2:_}));let A=F(e,"g",{class:"cc-drone__motor-group",transform:`translate(${g} ${_})`});A.append(F(e,"circle",{class:"cc-drone__motor",cx:0,cy:0,r:10}),F(e,"circle",{class:"cc-drone__hub",cx:0,cy:0,r:4}),F(e,"ellipse",{class:`cc-drone__prop ${b%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6}),F(e,"ellipse",{class:`cc-drone__prop ${b%2===0?"cc-drone__prop--a":"cc-drone__prop--b"}`,cx:0,cy:0,rx:24,ry:6,transform:"rotate(90)"})),d.append(A)}),d.append(F(e,"path",{class:"cc-drone__nose",d:"M -9 -20 L 0 -34 L 9 -20 Z"}),F(e,"rect",{class:"cc-drone__body",x:-30,y:-21,width:60,height:42,rx:14}),F(e,"rect",{class:"cc-drone__canopy",x:-18,y:-14,width:36,height:13,rx:7}),F(e,"circle",{class:"cc-drone__camera",cx:0,cy:9,r:10}),F(e,"circle",{class:"cc-drone__lens",cx:0,cy:9,r:4})),n.append(u,d);let S=c(e,"div","cc-telemetry__graphic-chips"),p=c(e,"span","cc-telemetry__chip","Phase: \u2014"),v=c(e,"span","cc-telemetry__chip","Altitude: \u2014"),h=c(e,"span","cc-telemetry__chip","Attitude: \u2014");S.append(p,v,h);let y=c(e,"p","cc-telemetry__graphic-note");return t.append(r,n,S,y),{panel:t,headTitle:i,badge:a,svg:n,shadow:u,craft:d,phaseChip:p,altChip:v,attitudeChip:h,note:y}}function $(e,t,r){return Math.min(r,Math.max(t,e))}function dt(e,t){let r=e.panel,i=!!t.available;r.setAttribute("data-available",String(i)),r.setAttribute("data-state",t.state),r.setAttribute("data-current",String(!!t.current)),r.setAttribute("data-animating",String(!!t.animating)),e.headTitle.textContent=t.headTitle,e.badge.textContent=t.state==="fresh"?"FRESH":t.state==="stale"?"FROZEN":t.state==="offline"?"OFFLINE":"UNAVAILABLE";let a=i?$(t.altitudeM??0,0,1.2):0,n=i?$(t.rollDeg??0,-45,45):0,o=i?$(t.pitchDeg??0,-45,45):0,s=i?t.yawDeg??0:0,u=130+n*.55,d=92+o*.55-a*14,f=i?1-a*.055:.86;e.craft.setAttribute("transform",`translate(${u.toFixed(1)} ${d.toFixed(1)}) rotate(${s.toFixed(1)}) scale(${f.toFixed(3)})`),e.craft.setAttribute("opacity",i?"1":"0.3"),e.shadow.setAttribute("rx",(i?50-a*10:44).toFixed(1)),e.shadow.setAttribute("ry",(i?8.5-a*1.5:7).toFixed(1)),e.shadow.setAttribute("opacity",(i?.3-a*.08:.18).toFixed(2)),i?(e.phaseChip.textContent=`Phase: ${t.phase??"unavailable"}`,e.altChip.textContent=`Altitude: ${t.altitudeM.toFixed(2)} m`,e.attitudeChip.textContent=`Roll ${t.rollDeg.toFixed(1)}\xB0 \xB7 Pitch ${t.pitchDeg.toFixed(1)}\xB0 \xB7 Yaw ${t.yawDeg.toFixed(0)}\xB0`,e.note.textContent=t.note,e.svg.setAttribute("aria-label",`Simulated quadcopter: ${t.phase??"unknown phase"}, altitude ${t.altitudeM.toFixed(2)} metres, roll ${t.rollDeg.toFixed(1)} degrees, pitch ${t.pitchDeg.toFixed(1)} degrees, yaw ${t.yawDeg.toFixed(1)} degrees. ${t.current?"Current estimator reading.":"Reading frozen and not current."}`)):(e.phaseChip.textContent="Phase: unavailable",e.altChip.textContent="Altitude: unavailable",e.attitudeChip.textContent="Attitude: unavailable",e.note.textContent=t.note,e.svg.setAttribute("aria-label","Simulated quadcopter graphic unavailable because no valid estimator readings are present."))}function mi(e,{timeoutMs:t=Se,signal:r}={}){return new Promise((i,a)=>{let n=!1,o,s=()=>{o!==void 0&&clearTimeout(o),r&&typeof r.removeEventListener=="function"&&r.removeEventListener("abort",d)},u=(f,S)=>{n||(n=!0,s(),f(S))},d=()=>{let f=new Error("Telemetry request aborted");f.code="ABORTED",u(a,f)};if(o=setTimeout(()=>{let f=new Error(`No telemetry completion within ${t} ms; request was not retried`);f.code="REQUEST_TIMEOUT",u(a,f)},t),r){if(r.aborted){d();return}typeof r.addEventListener=="function"&&r.addEventListener("abort",d,{once:!0})}Promise.resolve().then(()=>e.request(Xt,{})).then(f=>u(i,f),f=>u(a,f instanceof Error?f:new Error(String(f))))})}function hi(e){let t=e?.props?.widget?.props;return!!(t&&Object.prototype.hasOwnProperty.call(t,"fixture")&&t.fixture!==void 0&&t.fixture!==null)}function gi(e,t){let r=c(e,"header"),i=c(e,"div","cc-telemetry__eyebrow","CLAWCOPTER \xB7 NATIVE DASHBOARD WIDGET"),a=c(e,"h3","cc-telemetry__title","Board telemetry & simulated flight");a.id=t,r.append(i,a);let n=c(e,"div","cc-telemetry__banner");n.setAttribute("role","note");let o=Jt(e),s=ei(e,`${t}-connection`),u=c(e,"div","cc-telemetry__hero"),d=pi(e),f=c(e,"div","cc-telemetry__groups"),S=nt(e,`${t}-board`,"cc-telemetry__group--board"),p=nt(e,`${t}-sim`,"cc-telemetry__group--sim");f.append(S.group,p.group),u.append(d.panel,f);let v=ti(e),h=fi(e,`${t}-camera`),y=di(e,`${t}-inspection`),g=c(e,"p","cc-telemetry__note"),_=c(e,"p","cc-telemetry__meta"),b=c(e,"p","cc-telemetry__footer"),A=c(e,"section","cc-telemetry");return A.setAttribute("aria-labelledby",t),A.append(r,n,o.status,s.panel,u,v.panel,h.panel,y.panel,g,_,b),{root:A,banner:n,status:o,connection:s,graphic:d,board:S,simulation:p,instruments:v,camera:h,inspection:y,note:g,meta:_,footer:b}}function bi(e,t,r,i,a){let n=!1,o=typeof a=="string"&&G(a)?a:Ee(),s=c(r,"div","cc-telemetry__controls"),u=c(r,"label","cc-telemetry__control","Fixture scenario"),d=c(r,"select","cc-telemetry__select");d.setAttribute("aria-label","Fixture scenario");for(let l of ee){let m=r.createElement("option");m.value=l.id,m.textContent=l.label,d.append(m)}d.value=o,u.append(d),s.append(u),i.root.insertBefore?.(s,i.banner),typeof i.root.insertBefore!="function"&&(i.root.children.unshift(s),s.parent=i.root),i.root.setAttribute("data-mode","fixture"),i.root.setAttribute("data-fixture","true");let f=o,S=Date.now(),p=S,v=()=>S+(Date.now()-p),h=()=>{if(n)return;let l=v(),m=Ie(f,l),E=De(m,l);i.banner.textContent=E.sourceBanner,ot(i.status,E),st(i.connection,E.connection),re(i.board,E.diagnostics),re(i.simulation,E.simulation);let I=G(f),x=m.sample;dt(i.graphic,{available:!0,state:E.state,current:E.current,headTitle:"FIXTURE QUADCOPTER \u2014 LABELED SYNTHETIC",phase:I?.id==="fresh-hover"||I?.id==="stale-hover"||I?.id==="recovered-hover"?"hover":"ground",altitudeM:x.altitudeM,rollDeg:x.rollDeg,pitchDeg:x.pitchDeg,yawDeg:x.yawDeg,animating:E.current&&(I?.id==="fresh-hover"||I?.id==="recovered-hover"),note:`${J}. Graphic reacts only to synthetic fixture values.`}),ct(i.instruments,{available:!0,fixture:!0,state:E.state,current:E.current,phase:I?.id==="fresh-hover"||I?.id==="stale-hover"||I?.id==="recovered-hover"?"hover":"ground",altitudeM:x.altitudeM,rollDeg:x.rollDeg,pitchDeg:x.pitchDeg,yawDeg:x.yawDeg}),i.note.textContent=`${E.scenarioLabel}. ${E.note}`,i.meta.textContent=`Fixture sample age: ${E.ageLabel} \xB7 Sample timestamp: ${E.sampleTimestampLabel} \xB7 No live telemetry requested`,i.footer.textContent=E.footer,q(i.inspection,t),i.root.setAttribute("data-state",E.state)},y=lt(t).inspectionRehearsal;if(y){let l=c(r,"label","cc-telemetry__inspection-control","Inspection rehearsal \u2014 synthetic test data only"),m=c(r,"select","cc-telemetry__select");m.setAttribute("aria-label","Inspection rehearsal stage \u2014 synthetic test data only");for(let I of X){let x=r.createElement("option");x.value=I.id,x.textContent=`${I.label} \u2014 synthetic rehearsal`,m.append(x)}let E=typeof y=="string"&&X.some(I=>I.id===y)?y:"complete";m.value=E,l.append(m),i.inspection.controls.append(l),i.inspection.rehearsalActive=!0,i.inspection.rehearsalRecord=ve(E),m.addEventListener("change",()=>{n||(i.inspection.rehearsalRecord=ve(m.value),h())})}let g=()=>{n||G(d.value)&&(f=d.value,S=Date.now(),p=S,h())};d.addEventListener("change",g);let _=setInterval(h,1e3),b=()=>{n||(n=!0,clearInterval(_),d.removeEventListener("change",g),i.root.remove())},A=t?.signal;return A&&typeof A.addEventListener=="function"&&(A.aborted?b():A.addEventListener("abort",b,{once:!0})),h(),{update(){},dispose:b}}function vi(e,t,r,i){let a=t,n=!1,o=!1,s=0,u=null,d=Oe({freshnessTtlMs:2e3});i.root.setAttribute("data-mode","live"),i.root.setAttribute("data-fixture","false");let f=()=>{if(n)return;let A=Date.now(),l=d.snapshot(A),m=Ne(l,A);i.banner.textContent=m.banner,ot(i.status,m),st(i.connection,m.connection),re(i.board,m.board),re(i.simulation,m.simulation),dt(i.graphic,{available:m.graphic.available,state:m.graphic.state,current:m.graphic.current,headTitle:"SIMULATED CRAFT \u2014 ESTIMATOR DRIVEN",phase:m.graphic.phase,altitudeM:m.graphic.altitudeM,rollDeg:m.graphic.rollDeg,pitchDeg:m.graphic.pitchDeg,yawDeg:m.graphic.yawDeg,animating:m.graphic.animating,note:m.graphic.state==="fresh"?"Graphic follows available estimator readings; it never drives motors.":"Graphic frozen. No estimator extrapolation or fixture substitution."}),ct(i.instruments,{available:m.graphic.available,fixture:!1,state:m.graphic.state,current:m.graphic.current,phase:m.graphic.phase,altitudeM:m.graphic.altitudeM,rollDeg:m.graphic.rollDeg,pitchDeg:m.graphic.pitchDeg,yawDeg:m.graphic.yawDeg});let E=l.rejectedKeys??[];i.note.textContent=E.length>0?`Rejected malformed payloads: ${E.join(", ")}. Retained valid data was not replaced.`:l.lastFailureReason&&l.state!=="fresh"?`Last request issue: ${l.lastFailureReason}`:"Live response fields: online, info, status, wifi, estimator, diagnostics. Each payload must be an object or null.",i.meta.textContent=`Freshness window: ${2e3/1e3} s (fresh through the inclusive boundary) \xB7 Poll: ${1e3/1e3} s \xB7 Request deadline: ${Se/1e3} s \xB7 Sample age: ${m.sampleAgeLabel}`,i.footer.textContent=m.footer,q(i.inspection,a),i.root.setAttribute("data-state",m.state)},S=()=>{s+=1,u&&(u.abort(),u=null),o=!1},p=()=>{let A=a?.host?.connection;return A?A.connected!==!1&&A.canRead!==!1:!0},v=()=>{if(n)return;let A=a?.host;if(!A||typeof A.request!="function"){d.markFailure("Host request API is unavailable",Date.now()),f();return}if(!p()){o&&S(),d.markFailure("Gateway connection is offline or lacks read access",Date.now()),f();return}if(o)return;o=!0;let l=++s,m=typeof AbortController=="function"?new AbortController:null;u=m,mi(A,{timeoutMs:Se,signal:m?.signal}).then(I=>{n||l!==s||(d.applyResponse(I,Date.now()),f())},I=>{if(n||l!==s)return;let x=I?.code,w=x==="REQUEST_TIMEOUT"?"REQUEST_TIMEOUT: no completion by the 3000 ms deadline; request not retried":x==="ABORTED"?"Telemetry request cancelled":`Telemetry request failed: ${I?.message??"unknown error"}`;d.markFailure(w,Date.now()),f()}).finally(()=>{l===s&&(o=!1,u=null)})},h=setInterval(v,1e3),y=setInterval(f,Zt),g=a?.host?.subscribe?.(()=>{if(!n){if(!p()){o&&S(),d.markFailure("Gateway connection is offline or lacks read access",Date.now()),f();return}v(),f()}}),_=()=>{if(n)return;n=!0,clearInterval(h),clearInterval(y),S(),typeof g=="function"&&g();let A=a?.signal;A&&typeof A.removeEventListener=="function"&&A.removeEventListener("abort",_),i.root.remove()},b=a?.signal;return b&&typeof b.addEventListener=="function"&&(b.aborted?_():b.addEventListener("abort",_,{once:!0})),f(),n||v(),{update(A){n||(a=A,f())},dispose:_}}function yi(e,t){let r=e.ownerDocument??t?.host?.document??globalThis.document;if(!r)throw new Error("ClawCopter widget requires a document to render");let i=r.createElement("style");i.setAttribute(qt,""),i.textContent=Qt;let a=`cc-telemetry-title-${Math.random().toString(36).slice(2,10)}`,n=gi(r,a);return e.append(i,n.root),hi(t)?bi(e,t,r,n,t?.props?.widget?.props?.fixture):vi(e,t,r,n)}var Ci={id:Wt,activate(e){let t=e.ui.registerWidget({id:Kt,label:"ClawCopter telemetry",mount(r,i){return yi(r,i)}});return()=>{typeof t=="function"&&t()}}};export{Wt as PLUGIN_ID,Se as REQUEST_TIMEOUT_MS,Kt as WIDGET_ID,Ci as default,yi as mountWidget,mi as requestWithDeadline};
