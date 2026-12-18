import{n as e}from"./rolldown-runtime-Dxh6kD9_.js";import{D as t,et as n}from"./iframe-CTszrKCE.js";import{n as r,t as i}from"./Button-DwrqIZ9Q.js";import{A as a,O as ee,v as o}from"./fa-CDvbmavs.js";import{a as s,n as te,r as c,t as ne}from"./discoverFormats-2fi6w54N.js";import{_ as l,a as u,c as d,o as re,p as ie,r as ae,s as oe,t as se,u as ce,v as le}from"./inputFiles-DNv2hq5N.js";import{n as f,t as ue}from"./Dropzone-DUBKu_Ew.js";import{n as de,t as p}from"./StickyHeader-BRHyMgzw.js";function m(){return(m=e((()=>{c(),s()})))()}var h;function g(){return(g=e((()=>{n(),s(),c(),d(),u(),l(),m(),h=le})))()}function fe(e,t=!0){let[n,r]=(0,_.useState)([]),i=e?.width,a=e?.height;return(0,_.useEffect)(()=>{if(!t)return;let e=!1;return ne(i&&a&&i>0&&a>0?{width:i,height:a}:void 0).then(t=>{e||r(t)}),()=>{e=!0}},[t,i,a]),n}var _;function v(){return(v=e((()=>{_=n(),c()})))()}var y,b;function x(){return(x=e((()=>{y=t(),b=({formats:e,value:t,onChange:n,disabled:r})=>{let i=e.some(e=>e.isSupported===!1);return(0,y.jsxs)(`div`,{className:`input-group`,children:[(0,y.jsx)(`label`,{htmlFor:`format`,children:`Output Format`}),(0,y.jsxs)(`select`,{id:`format`,value:t,onChange:e=>n(e.target.value),disabled:r||e.length===0,children:[(0,y.jsx)(`optgroup`,{label:`Supports Alpha`,children:e.filter(e=>e.supportsAlpha).map(e=>(0,y.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))}),(0,y.jsx)(`optgroup`,{label:`Standard`,children:e.filter(e=>!e.supportsAlpha).map(e=>(0,y.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))})]}),i&&(0,y.jsx)(`p`,{className:`hint-text hint-text--info`,children:`Some formats are disabled because they are not supported by your browser.`})]})},b.__docgenInfo={description:``,methods:[],displayName:`FormatSelector`,props:{formats:{required:!0,tsType:{name:`Array`,elements:[{name:`DiscoveredVideoFormat`}],raw:`DiscoveredVideoFormat[]`},description:``},value:{required:!0,tsType:{name:`string`},description:``},onChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(formatId: string) => void`,signature:{arguments:[{type:{name:`string`},name:`formatId`}],return:{name:`void`}}},description:``},disabled:{required:!1,tsType:{name:`boolean`},description:``}}}})))()}var S,C,w;function T(){return(T=e((()=>{S=n(),g(),v(),c(),f(),d(),l(),u(),r(),x(),a(),de(),C=t(),w=({inputSource:e,onInputSourceChange:t,fileName:n,onFileNameChange:r,duration:a,onDurationChange:s,hold:c,onHoldChange:ne,fps:l,onFpsChange:u,preset:d,onPresetChange:le,scale:f,onScaleChange:de,backgroundColor:m,onBackgroundColorChange:g,format:_,onFormatChange:v,isTransparent:y,onIsTransparentChange:x,captureMethod:w,onCaptureMethodChange:T,isDragging:E,onIsDraggingChange:D,state:O,onStartRender:k,validationError:A,originalDim:j,targetDim:M,renderedUrl:N,metadata:P,onMetadataChange:F,loop:I=!0,onLoopChange:L,detectedDuration:R,onOpenSamples:z,onClearSvg:B,onUploadError:V,discoveredFormats:H})=>{let U=(0,S.useRef)([]),W=O.isRendering||!!N,G=!!e,K=W||!G,q=(0,S.useMemo)(()=>e?ce.get(e.formatId)?.capability:void 0,[e])?.supportsCaptureMethod??!0,J=j.isDimensionsDetected?d:ie,Y=(0,S.useMemo)(()=>M||(j.width&&j.height&&j.width>0&&j.height>0?h(j.width,j.height,{preset:J,scale:f}):null),[M,j.width,j.height,J,f]),pe=fe(Y,!H),X=H??pe,Z=(0,S.useMemo)(()=>X.find(e=>e.id===_),[X,_]),Q=(0,S.useMemo)(()=>Z??te(_),[Z,_]),me=Z?.supportsAlpha??!1,he=Q?.supportsLoop?void 0:`Looping is only supported for animated image formats (WebP, aPNG, GIF).`,ge=(e,n)=>{let r=se(e);if(!r)return;let i=ae(r);if(typeof e.size==`number`&&e.size>i){V?.(`${r.capability.label} file "${e.name}" (${Math.round(e.size/1048576)} MiB) exceeds maximum supported size (${Math.round(i/1048576)} MiB).`);return}let a=new FileReader;a.onload=i=>{let a=i.target?.result;if(a==null)return;if(!r.capability.isBinary&&typeof a==`string`&&re(a)){V?.(`File "${e.name}" contains binary archive bytes under a text extension. Keep the original .lottie or .tgs extension.`);return}let ee=r.getBaseName(e.name),o=Q?.extension??`.webm`;t({formatId:r.capability.id,data:a,fileName:e.name},`${ee}${o}`,n)},r.capability.isBinary?a.readAsArrayBuffer(e):a.readAsText(e)},_e=e=>{e.target.files?.[0]&&ge(e.target.files[0],`file-picker`),e.target.value=``},ve=e=>{e.preventDefault(),e.stopPropagation(),D(!1);let t=e.dataTransfer.files?.[0];t&&oe(t)&&ge(t,`drag-and-drop`)},$=(0,S.useCallback)(e=>{let t=U.current.find(t=>t.id===e),i=t??te(e);v(e),i&&r(n.replace(/\.[^/.]+$/,i.extension)),t&&!t.supportsAlpha&&x(!1)},[n,r,v,x]);return(0,S.useEffect)(()=>{U.current=X;let e=X.find(e=>e.id===_);if(e){if(!e.isSupported){let e=X.find(e=>e.isSupported);if(e){$(e.id);return}}!e.supportsAlpha&&y&&x(!1)}},[X,_,$,y,x]),(0,C.jsxs)(`aside`,{className:`config-panel`,children:[(0,C.jsxs)(`div`,{className:`config-content`,tabIndex:0,"aria-label":`Configuration sections`,children:[(0,C.jsxs)(`section`,{id:`studio-source`,className:`config-section ${W?`is-locked`:``}`,"aria-disabled":W,children:[(0,C.jsx)(p,{as:`h2`,"aria-disabled":W,children:`1. Source`}),(0,C.jsx)(ue,{inputSource:e,isDragging:E,setIsDragging:D,onFileChange:_e,onDrop:ve,disabled:W}),(0,C.jsxs)(`div`,{className:`source-actions`,children:[z&&(0,C.jsxs)(i,{variant:`secondary`,className:`source-action-btn`,onClick:z,disabled:W,type:`button`,"aria-label":`Browse sample animations`,children:[(0,C.jsx)(o,{size:12,className:`btn-icon`}),` Browse Samples`]}),B&&(0,C.jsxs)(i,{variant:`secondary`,className:`source-action-btn source-action-btn--clear`,onClick:B,disabled:!G||W,type:`button`,"aria-label":`Clear active animation and return to home screen`,children:[(0,C.jsx)(ee,{size:12,className:`btn-icon`}),` Clear File`]})]})]}),(0,C.jsxs)(`section`,{className:`config-section ${K?`is-locked`:``}`,"aria-disabled":K,children:[(0,C.jsx)(p,{as:`h2`,"aria-disabled":K,children:`2. Format`}),(0,C.jsx)(b,{formats:X,value:_,onChange:$,disabled:K}),(0,C.jsx)(`div`,{className:`input-group`,children:(0,C.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,C.jsx)(`input`,{type:`checkbox`,id:`loop-animation`,checked:I,onChange:e=>L?.(e.target.checked),disabled:K||!Q?.supportsLoop,title:he}),(0,C.jsx)(`label`,{htmlFor:`loop-animation`,title:he,children:`Loop Animation`})]})}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsx)(`label`,{htmlFor:`resolution`,children:`Resolution`}),(0,C.jsxs)(`select`,{id:`resolution`,value:J,onChange:e=>le(e.target.value),disabled:K||!j.isDimensionsDetected,children:[(0,C.jsx)(`option`,{value:`original`,children:`Original Size`}),(0,C.jsx)(`option`,{value:`720p`,children:`720p (Fit)`}),(0,C.jsx)(`option`,{value:`1080p`,children:`1080p (Fit)`})]}),G&&j.isDimensionsDetected&&Y&&(0,C.jsxs)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":K,children:[`Target resolution: `,Y.width,` x`,` `,Y.height,` px`]}),G&&!j.isDimensionsDetected&&(0,C.jsxs)(`p`,{className:`hint-text`,"aria-disabled":K||!j.isDimensionsDetected,children:[`Warning: Could not detect input dimensions. Defaulting to`,` `,`720p`,`.`]})]}),J===`original`&&(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsxs)(`label`,{htmlFor:`scale`,children:[`Scale (`,f,`x)`]}),(0,C.jsx)(`input`,{type:`range`,id:`scale`,min:`1`,max:`4`,step:`0.5`,value:f,onChange:e=>de(parseFloat(e.target.value)),disabled:K})]}),(0,C.jsxs)(`div`,{className:`grid-3`,children:[(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsxs)(`div`,{className:`duration-label-wrapper`,children:[(0,C.jsx)(`label`,{htmlFor:`duration`,children:`Dur. (s)`}),R!==void 0&&R>0&&R!==a&&(0,C.jsx)(`button`,{type:`button`,className:`reset-duration-btn`,onClick:()=>s(R),disabled:K,title:`Reset to detected duration (${R}s)`,children:`↺ Reset`})]}),(0,C.jsx)(`input`,{type:`number`,id:`duration`,className:a>300?`input-warning`:``,value:isNaN(a)?``:a,onChange:e=>{let t=parseFloat(e.target.value);s(isNaN(t)?0:t)},min:.1,step:.1,disabled:K}),a>300&&(0,C.jsx)(`span`,{className:`duration-warning-text`,role:`status`,title:`Duration exceeds 5 minutes (300s). Rendering may take significant time.`,children:`⚠️ Long duration`})]}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsx)(`label`,{htmlFor:`hold`,children:`Hold (s)`}),(0,C.jsx)(`input`,{type:`number`,id:`hold`,value:isNaN(c)?``:c,onChange:e=>{let t=parseFloat(e.target.value);ne(isNaN(t)?0:t)},min:0,step:.5,disabled:K})]}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsx)(`label`,{htmlFor:`fps`,children:`FPS`}),(0,C.jsx)(`input`,{type:`number`,id:`fps`,value:isNaN(l)?``:l,onChange:e=>{let t=parseInt(e.target.value,10);u(isNaN(t)?0:t)},min:1,max:60,disabled:K})]})]})]}),(0,C.jsxs)(`section`,{className:`config-section ${K?`is-locked`:``}`,"aria-disabled":K,children:[(0,C.jsx)(p,{as:`h2`,"aria-disabled":K,children:`3. Canvas`}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,C.jsx)(`input`,{type:`checkbox`,id:`transparent`,checked:y,onChange:e=>x(e.target.checked),disabled:K||!me}),(0,C.jsx)(`label`,{htmlFor:`transparent`,children:`Transparent Background`})]}),!me&&(0,C.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":K,children:`Transparency only supported for formats with alpha channel support.`})]}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsx)(`label`,{htmlFor:`bg-color`,children:`Background`}),(0,C.jsxs)(`div`,{className:`color-picker-wrapper`,children:[(0,C.jsx)(`input`,{type:`color`,id:`bg-color`,value:m,onChange:e=>g(e.target.value),disabled:K||y&&!Q?.needsColorKeying}),(0,C.jsx)(`input`,{type:`text`,value:m,onChange:e=>g(e.target.value),disabled:K||y&&!Q?.needsColorKeying,className:`color-text-input`,"aria-label":`Background color hex code`})]})]}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsx)(`label`,{htmlFor:`capture-method`,children:`Capture Method`}),(0,C.jsxs)(`select`,{id:`capture-method`,value:w,onChange:e=>T(e.target.value),disabled:K||!q,children:[(0,C.jsx)(`option`,{value:`optimal`,title:`Bakes key animation properties into frames for faster rendering.`,children:`Optimal (Fast)`}),(0,C.jsx)(`option`,{value:`high-fidelity`,title:`Bakes all computed SVG and CSS properties into frames for maximum accuracy.`,children:`High Fidelity (Slow)`})]}),(0,C.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":K||!q,children:q?w===`optimal`?`Optimal (Fast): Bakes key animation properties into frames. Faster export for standard SVGs.`:`High Fidelity (Slow): Bakes all computed SVG and CSS properties into frames for maximum visual accuracy.`:`Capture Method only applies to SVG inputs.`})]})]}),(0,C.jsxs)(`section`,{className:`config-section ${K?`is-locked`:``}`,"aria-disabled":K,children:[(0,C.jsx)(p,{as:`h2`,"aria-disabled":K,children:`4. Metadata`}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsx)(`label`,{htmlFor:`meta-title`,children:`Title`}),(0,C.jsx)(`input`,{type:`text`,id:`meta-title`,value:P.title||``,onChange:e=>F({...P,title:e.target.value}),disabled:K||!Q?.supportsMetadata,placeholder:`Video title`})]}),(0,C.jsxs)(`div`,{className:`input-group`,children:[(0,C.jsx)(`label`,{htmlFor:`meta-comment`,children:`Comment`}),(0,C.jsx)(`textarea`,{id:`meta-comment`,value:P.comment||``,onChange:e=>F({...P,comment:e.target.value}),disabled:K||!Q?.supportsMetadata,placeholder:`Additional notes`,rows:2,className:`textarea-input`})]})]})]}),(0,C.jsxs)(`div`,{className:`render-actions`,children:[A&&(0,C.jsx)(`p`,{className:`validation-error`,role:`alert`,children:A}),(0,C.jsx)(i,{variant:`primary`,onClick:k,disabled:!G||W||!!A,children:O.isRendering?`Processing...`:`Export ${_.toUpperCase()}`})]})]})},w.__docgenInfo={description:``,methods:[],displayName:`ConfigPanel`,props:{inputSource:{required:!0,tsType:{name:`union`,raw:`InputSource | null`,elements:[{name:`InputSource`},{name:`null`}]},description:``},onInputSourceChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(
  source: InputSource,
  fileName: string,
  method: 'file-picker' | 'drag-and-drop'
) => void`,signature:{arguments:[{type:{name:`InputSource`},name:`source`},{type:{name:`string`},name:`fileName`},{type:{name:`union`,raw:`'file-picker' | 'drag-and-drop'`,elements:[{name:`literal`,value:`'file-picker'`},{name:`literal`,value:`'drag-and-drop'`}]},name:`method`}],return:{name:`void`}}},description:``},fileName:{required:!0,tsType:{name:`string`},description:``},onFileNameChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(name: string) => void`,signature:{arguments:[{type:{name:`string`},name:`name`}],return:{name:`void`}}},description:``},duration:{required:!0,tsType:{name:`number`},description:``},onDurationChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: number) => void`,signature:{arguments:[{type:{name:`number`},name:`d`}],return:{name:`void`}}},description:``},hold:{required:!0,tsType:{name:`number`},description:``},onHoldChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(h: number) => void`,signature:{arguments:[{type:{name:`number`},name:`h`}],return:{name:`void`}}},description:``},fps:{required:!0,tsType:{name:`number`},description:``},onFpsChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: number) => void`,signature:{arguments:[{type:{name:`number`},name:`f`}],return:{name:`void`}}},description:``},preset:{required:!0,tsType:{name:`ResolutionPreset`},description:``},onPresetChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(p: ResolutionPreset) => void`,signature:{arguments:[{type:{name:`ResolutionPreset`},name:`p`}],return:{name:`void`}}},description:``},scale:{required:!0,tsType:{name:`number`},description:``},onScaleChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(s: number) => void`,signature:{arguments:[{type:{name:`number`},name:`s`}],return:{name:`void`}}},description:``},backgroundColor:{required:!0,tsType:{name:`string`},description:``},onBackgroundColorChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(c: string) => void`,signature:{arguments:[{type:{name:`string`},name:`c`}],return:{name:`void`}}},description:``},format:{required:!0,tsType:{name:`string`},description:``},onFormatChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: string) => void`,signature:{arguments:[{type:{name:`string`},name:`f`}],return:{name:`void`}}},description:``},isTransparent:{required:!0,tsType:{name:`boolean`},description:``},onIsTransparentChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(t: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`t`}],return:{name:`void`}}},description:``},captureMethod:{required:!0,tsType:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},description:``},onCaptureMethodChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: 'optimal' | 'high-fidelity') => void`,signature:{arguments:[{type:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},name:`m`}],return:{name:`void`}}},description:``},isDragging:{required:!0,tsType:{name:`boolean`},description:``},onIsDraggingChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`d`}],return:{name:`void`}}},description:``},state:{required:!0,tsType:{name:`RenderState`},description:``},onStartRender:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},validationError:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},originalDim:{required:!0,tsType:{name:`signature`,type:`object`,raw:`{
  width?: number;
  height?: number;
  isDimensionsDetected: boolean;
}`,signature:{properties:[{key:`width`,value:{name:`number`,required:!1}},{key:`height`,value:{name:`number`,required:!1}},{key:`isDimensionsDetected`,value:{name:`boolean`,required:!0}}]}},description:``},targetDim:{required:!1,tsType:{name:`signature`,type:`object`,raw:`{ width: number; height: number }`,signature:{properties:[{key:`width`,value:{name:`number`,required:!0}},{key:`height`,value:{name:`number`,required:!0}}]}},description:``},renderedUrl:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},metadata:{required:!0,tsType:{name:`VideoMetadata`},description:``},onMetadataChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: VideoMetadata) => void`,signature:{arguments:[{type:{name:`VideoMetadata`},name:`m`}],return:{name:`void`}}},description:``},loop:{required:!1,tsType:{name:`boolean`},description:``,defaultValue:{value:`true`,computed:!1}},onLoopChange:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(loop: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`loop`}],return:{name:`void`}}},description:``},detectedDuration:{required:!1,tsType:{name:`number`},description:``},onOpenSamples:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onClearSvg:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onUploadError:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(error: string | null) => void`,signature:{arguments:[{type:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},name:`error`}],return:{name:`void`}}},description:``},discoveredFormats:{required:!1,tsType:{name:`Array`,elements:[{name:`DiscoveredVideoFormat`}],raw:`DiscoveredVideoFormat[]`},description:``}}}})))()}var E,D,O,k,A,j,M,N,P,F,I,L,R,z;function B(){return(B=e((()=>{T(),E=t(),D={formatId:`svg`,data:`<svg></svg>`,fileName:`animation.svg`},O={title:`Components/ConfigPanel`,component:w,args:{inputSource:null,onInputSourceChange:(e,t)=>console.log(`Input source change`,t),fileName:`animation.webm`,onFileNameChange:e=>console.log(`File name change`,e),duration:5,onDurationChange:e=>console.log(`Duration change`,e),hold:0,onHoldChange:e=>console.log(`Hold change`,e),fps:60,onFpsChange:e=>console.log(`FPS change`,e),preset:`original`,onPresetChange:e=>console.log(`Preset change`,e),scale:1,onScaleChange:e=>console.log(`Scale change`,e),backgroundColor:`#ffffff`,onBackgroundColorChange:e=>console.log(`Background color change`,e),format:`webm`,onFormatChange:e=>console.log(`Format change`,e),isTransparent:!1,onIsTransparentChange:e=>console.log(`Is transparent change`,e),captureMethod:`optimal`,onCaptureMethodChange:e=>console.log(`Capture method change`,e),isDragging:!1,onIsDraggingChange:e=>console.log(`Is dragging change`,e),state:{isRendering:!1,status:`Idle`,progress:0},onStartRender:()=>console.log(`Start render`),originalDim:{isDimensionsDetected:!1},renderedUrl:null,metadata:{title:``,comment:``},onMetadataChange:e=>console.log(`Metadata change`,e),loop:!0,onLoopChange:e=>console.log(`Loop change`,e),detectedDuration:5},decorators:[e=>(0,E.jsx)(`div`,{className:`story-wrapper`,children:(0,E.jsx)(e,{})})]},k={},A={args:{inputSource:D,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},j={args:{inputSource:D,format:`webm`,isTransparent:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},M={args:{inputSource:D,format:`mp4`,isTransparent:!1,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},N={args:{state:{isRendering:!0,status:`Processing...`,progress:45},inputSource:D,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},P={args:{inputSource:D,originalDim:{isDimensionsDetected:!1}}},F={args:{inputSource:D,format:`gif`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},I={args:{inputSource:D,format:`mp4`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},L={args:{inputSource:D,duration:350,detectedDuration:350,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},R={args:{inputSource:D,duration:10,detectedDuration:3.5,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},z=[`Default`,`WithSvg`,`TransparentEnabled`,`TransparentDisabled`,`Rendering`,`WithError`,`LoopSupportedAnimated`,`LoopDisabledVideo`,`WithDurationWarning`,`WithCustomDuration`],k.parameters={...k.parameters,docs:{...k.parameters?.docs,source:{originalSource:`{}`,...k.parameters?.docs?.source}}},A.parameters={...A.parameters,docs:{...A.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...A.parameters?.docs?.source}}},j.parameters={...j.parameters,docs:{...j.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'webm',
    isTransparent: true,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...j.parameters?.docs?.source}}},M.parameters={...M.parameters,docs:{...M.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'mp4',
    isTransparent: false,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...M.parameters?.docs?.source}}},N.parameters={...N.parameters,docs:{...N.parameters?.docs,source:{originalSource:`{
  args: {
    state: {
      isRendering: true,
      status: 'Processing...',
      progress: 45
    },
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...N.parameters?.docs?.source}}},P.parameters={...P.parameters,docs:{...P.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      isDimensionsDetected: false
    }
  }
}`,...P.parameters?.docs?.source}}},F.parameters={...F.parameters,docs:{...F.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'gif',
    loop: true,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...F.parameters?.docs?.source}}},I.parameters={...I.parameters,docs:{...I.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'mp4',
    loop: true,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...I.parameters?.docs?.source}}},L.parameters={...L.parameters,docs:{...L.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    duration: 350,
    detectedDuration: 350,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...L.parameters?.docs?.source}}},R.parameters={...R.parameters,docs:{...R.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    duration: 10,
    detectedDuration: 3.5,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...R.parameters?.docs?.source}}}})))()}B();export{k as Default,I as LoopDisabledVideo,F as LoopSupportedAnimated,N as Rendering,M as TransparentDisabled,j as TransparentEnabled,R as WithCustomDuration,L as WithDurationWarning,P as WithError,A as WithSvg,z as __namedExportsOrder,O as default};