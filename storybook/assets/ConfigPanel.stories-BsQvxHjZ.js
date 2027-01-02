import{n as e}from"./rolldown-runtime-Dxh6kD9_.js";import{D as t,et as n}from"./iframe-DXYrzpIa.js";import{n as r,t as i}from"./Button-CWRG63XH.js";import{j as a,k as o,m as s,y as c}from"./fa-BRFmz0Mc.js";import{a as l,c as u,n as d,o as ee,r as f,s as te,t as ne}from"./discoverFormats-qzWzRnAm.js";import{n as re,o as p,s as m,t as ie}from"./dimensionUtils-XlhxvjpU.js";import{a as h,c as g,g as ae,o as oe,r as se,s as ce,t as le}from"./inputFiles-DDjakzhs.js";import{n as ue,t as de}from"./Dropzone-Wws53MWH.js";import{n as _,t as v}from"./StickyHeader-CJeoAx94.js";function y(){return(y=e((()=>{f()})))()}function b(){return(b=e((()=>{y()})))()}var fe;function pe(){return(pe=e((()=>{n(),u(),f(),g(),h(),p(),y(),b(),fe=m})))()}function me(e,t,n,r){let[i,a]=(0,x.useState)([]),o=e.width,s=e.height,c=te(n),l=Number.isFinite(o)&&Number.isFinite(s)&&o>0&&s>0,u=Number.isFinite(r)&&r>0,d=(0,x.useRef)(!1);return(0,x.useEffect)(()=>{if(!t||!l||!u)return;let e=!1,n={width:o,height:s,quality:c,frameRate:r},i=()=>{ne(n).then(t=>{e||a(t)})};if(!d.current)return d.current=!0,i(),()=>{e=!0};let ee=setTimeout(i,S);return()=>{e=!0,clearTimeout(ee)}},[t,l,u,o,s,c,r]),i}var x,S;function C(){return(C=e((()=>{x=n(),f(),l(),S=150})))()}var w,T;function E(){return(E=e((()=>{w=t(),T=({formats:e,value:t,onChange:n,disabled:r})=>{let i=e.some(e=>e.isSupported===!1);return(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`format`,children:`Output Format`}),(0,w.jsxs)(`select`,{id:`format`,value:t,onChange:e=>n(e.target.value),disabled:r||e.length===0,children:[(0,w.jsx)(`optgroup`,{label:`Supports Alpha`,children:e.filter(e=>e.supportsAlpha).map(e=>(0,w.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))}),(0,w.jsx)(`optgroup`,{label:`Standard`,children:e.filter(e=>!e.supportsAlpha).map(e=>(0,w.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))})]}),i&&(0,w.jsx)(`p`,{className:`hint-text hint-text--info`,children:`Some formats are disabled because they are not supported by your browser.`})]})},T.__docgenInfo={description:``,methods:[],displayName:`FormatSelector`,props:{formats:{required:!0,tsType:{name:`unknown`},description:``},value:{required:!0,tsType:{name:`string`},description:``},onChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(formatId: string) => void`,signature:{arguments:[{type:{name:`string`},name:`formatId`}],return:{name:`void`}}},description:``},disabled:{required:!1,tsType:{name:`boolean`},description:``}}}})))()}var D,O,k;function A(){return(A=e((()=>{D=n(),pe(),C(),f(),l(),ue(),g(),p(),h(),r(),E(),a(),_(),O=t(),k=({inputSource:e,onInputSourceChange:t,duration:n,onDurationChange:r,hold:a,onHoldChange:l,fps:u,onFpsChange:f,preset:ne,onPresetChange:p,scale:m,onScaleChange:h,backgroundColor:g,onBackgroundColorChange:ue,format:_,onFormatChange:y,quality:b,onQualityChange:pe,isTransparent:x,onIsTransparentChange:S,captureMethod:C,onCaptureMethodChange:w,isDragging:E,onIsDraggingChange:k,state:A,onStartRender:j,validationError:M,originalDim:N,targetDim:P,renderedUrl:F,metadata:I,onMetadataChange:L,loop:R=!0,onLoopChange:z,detectedDuration:B,onOpenSamples:V,onClearSvg:H,onUploadError:U,warnings:W,discoveredFormats:G})=>{let K=A.isRendering||!!F,q=!!e,J=K||!q,he=(0,D.useMemo)(()=>e?ae.get(e.formatId)?.capability:void 0,[e])?.supportsCaptureMethod??!0,Y=N.isDimensionsDetected?ne:re,X=(0,D.useMemo)(()=>P||(N.width&&N.height&&N.width>0&&N.height>0?fe(N.width,N.height,{preset:Y,scale:m}):null),[P,N.width,N.height,Y,m]),ge=me(X??ie,!G,te(b),u),Z=G??ge,_e=(0,D.useMemo)(()=>Z.find(e=>e.id===_),[Z,_]),Q=(0,D.useMemo)(()=>_e??d(_),[_e,_]),ve=_e?.supportsAlpha??!1,ye=!!(x&&Q?.needsColorKeying),$=J||x&&!Q?.needsColorKeying,be=ye?`Edge Matte Color: semi-transparent pixels blend against this color when using binary color-keyed transparency.`:x?`Disabled when Transparent Background is active for alpha-capable formats.`:`Solid canvas background color behind the animation.`,xe=Q?.supportsLoop?void 0:`Looping is only supported for animated image formats (WebP, aPNG, GIF).`,Se=(e,n)=>{let r=le(e);if(!r)return;let i=se(r);if(typeof e.size==`number`&&e.size>i){U?.(`${r.capability.label} file "${e.name}" (${Math.round(e.size/1048576)} MiB) exceeds maximum supported size (${Math.round(i/1048576)} MiB).`);return}let a=new FileReader;a.onload=i=>{let a=i.target?.result;a!=null&&(!r.capability.isBinary&&typeof a==`string`&&oe(a)?U?.(`File "${e.name}" contains binary archive bytes under a text extension. Keep the original .lottie or .tgs extension.`):t({formatId:r.capability.id,data:a,fileName:e.name},n))},r.capability.isBinary?a.readAsArrayBuffer(e):a.readAsText(e)},Ce=e=>{e.target.files?.[0]&&Se(e.target.files[0],`file-picker`),e.target.value=``},we=e=>{e.preventDefault(),e.stopPropagation(),k(!1);let t=e.dataTransfer.files?.[0];t&&ce(t)&&Se(t,`drag-and-drop`)},Te=(0,D.useCallback)(e=>{let t=Z.find(t=>t.id===e);y(e),t&&!t.supportsAlpha&&S(!1)},[Z,y,S]),Ee=(0,D.useRef)(null),De=(0,D.useRef)(null),Oe=(0,D.useCallback)(()=>{let e=De.current;if(!e)return;let t=window.matchMedia?.(`(prefers-reduced-motion: reduce)`).matches?`auto`:`smooth`,n=Ee.current;if(n&&n.scrollHeight>n.clientHeight+1){let r=n.getBoundingClientRect(),i=e.getBoundingClientRect(),a=Math.max(0,n.scrollTop+(i.top-r.top));typeof n.scrollTo==`function`?n.scrollTo({top:a,behavior:t}):n.scrollTop=a}else e.scrollIntoView?.({behavior:t,block:`start`})},[]);return(0,O.jsxs)(`aside`,{className:`config-panel`,children:[(0,O.jsxs)(`div`,{ref:Ee,className:`config-content`,tabIndex:0,"aria-label":`Configuration sections`,children:[(0,O.jsxs)(`section`,{id:`studio-source`,className:`config-section ${K?`is-locked`:``}`,"aria-disabled":K,children:[(0,O.jsx)(v,{as:`h2`,"aria-disabled":K,children:`1. Source`}),(0,O.jsx)(de,{inputSource:e,isDragging:E,setIsDragging:k,onFileChange:Ce,onDrop:we,disabled:K}),(0,O.jsxs)(`div`,{className:`source-actions`,children:[V&&(0,O.jsxs)(i,{variant:`secondary`,className:`source-action-btn`,onClick:V,disabled:K,type:`button`,"aria-label":`Browse sample animations`,children:[(0,O.jsx)(c,{size:12,className:`btn-icon`}),` Browse Samples`]}),H&&(0,O.jsxs)(i,{variant:`secondary`,className:`source-action-btn source-action-btn--clear`,onClick:H,disabled:!q||K,type:`button`,"aria-label":`Clear active animation and return to home screen`,children:[(0,O.jsx)(o,{size:12,className:`btn-icon`}),` Clear File`]})]})]}),(0,O.jsxs)(`section`,{className:`config-section ${J?`is-locked`:``}`,"aria-disabled":J,children:[(0,O.jsx)(v,{as:`h2`,"aria-disabled":J,children:`2. Format`}),(0,O.jsx)(T,{formats:Z,value:_,onChange:Te,disabled:J}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`quality`,children:`Quality`}),(0,O.jsxs)(`select`,{id:`quality`,value:te(b),onChange:e=>{let t=e.target.value;ee(t)&&pe(t)},disabled:J,children:[(0,O.jsx)(`option`,{value:`low`,children:`Low`}),(0,O.jsx)(`option`,{value:`medium`,children:`Medium`}),(0,O.jsx)(`option`,{value:`high`,children:`High (Default)`}),(0,O.jsx)(`option`,{value:`very-high`,children:`Very High`})]}),(0,O.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":J,children:`High (Default) balances visual fidelity and file size; Very High uses maximum palette/lossless aPNG or peak bitrate.`})]}),(0,O.jsx)(`div`,{className:`input-group`,children:(0,O.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,O.jsx)(`input`,{type:`checkbox`,id:`loop-animation`,checked:R,onChange:e=>z?.(e.target.checked),disabled:J||!Q?.supportsLoop,title:xe}),(0,O.jsx)(`label`,{htmlFor:`loop-animation`,title:xe,children:`Loop Animation`})]})}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`resolution`,children:`Resolution`}),(0,O.jsxs)(`select`,{id:`resolution`,value:Y,onChange:e=>p(e.target.value),disabled:J||!N.isDimensionsDetected,children:[(0,O.jsx)(`option`,{value:`original`,children:`Original Size`}),(0,O.jsx)(`option`,{value:`720p`,children:`720p (Fit)`}),(0,O.jsx)(`option`,{value:`1080p`,children:`1080p (Fit)`})]}),q&&N.isDimensionsDetected&&X&&(0,O.jsxs)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":J,children:[`Target resolution: `,X.width,` x`,` `,X.height,` px`]}),q&&!N.isDimensionsDetected&&(0,O.jsxs)(`p`,{className:`hint-text`,"aria-disabled":J||!N.isDimensionsDetected,children:[`Warning: Could not detect input dimensions. Defaulting to`,` `,`720p`,`.`]})]}),Y===`original`&&(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsxs)(`label`,{htmlFor:`scale`,children:[`Scale (`,m,`x)`]}),(0,O.jsx)(`input`,{type:`range`,id:`scale`,min:`1`,max:`4`,step:`0.5`,value:m,onChange:e=>h(parseFloat(e.target.value)),disabled:J})]}),(0,O.jsxs)(`div`,{className:`grid-3`,children:[(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsxs)(`div`,{className:`duration-label-wrapper`,children:[(0,O.jsx)(`label`,{htmlFor:`duration`,children:`Dur. (s)`}),B!==void 0&&B>0&&B!==n&&(0,O.jsx)(`button`,{type:`button`,className:`reset-duration-btn`,onClick:()=>r(B),disabled:J,title:`Reset to detected duration (${B}s)`,children:`↺ Reset`})]}),(0,O.jsx)(`input`,{type:`number`,id:`duration`,value:isNaN(n)?``:n,onChange:e=>{let t=parseFloat(e.target.value);r(isNaN(t)?0:t)},min:.1,step:.1,disabled:J})]}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`hold`,children:`Hold (s)`}),(0,O.jsx)(`input`,{type:`number`,id:`hold`,value:isNaN(a)?``:a,onChange:e=>{let t=parseFloat(e.target.value);l(isNaN(t)?0:t)},min:0,step:.5,disabled:J})]}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`fps`,children:`FPS`}),(0,O.jsx)(`input`,{type:`number`,id:`fps`,value:isNaN(u)?``:u,onChange:e=>{let t=parseInt(e.target.value,10);f(isNaN(t)?0:t)},min:1,max:240,disabled:J})]})]})]}),(0,O.jsxs)(`section`,{className:`config-section ${J?`is-locked`:``}`,"aria-disabled":J,children:[(0,O.jsx)(v,{as:`h2`,"aria-disabled":J,children:`3. Canvas`}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,O.jsx)(`input`,{type:`checkbox`,id:`transparent`,checked:x,onChange:e=>S(e.target.checked),disabled:J||!ve}),(0,O.jsx)(`label`,{htmlFor:`transparent`,children:`Transparent Background`})]}),!ve&&(0,O.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":J,children:`Transparency only supported for formats with alpha channel support.`})]}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`bg-color`,children:ye?`Edge Matte Color`:`Background`}),(0,O.jsxs)(`div`,{className:`color-picker-wrapper`,children:[(0,O.jsx)(`input`,{type:`color`,id:`bg-color`,value:g,onChange:e=>ue(e.target.value),disabled:$}),(0,O.jsx)(`input`,{type:`text`,value:g,onChange:e=>ue(e.target.value),disabled:$,className:`color-text-input`,"aria-label":`Background color hex code`})]}),(0,O.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":$,children:be})]}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`capture-method`,children:`Capture Method`}),(0,O.jsxs)(`select`,{id:`capture-method`,value:C,onChange:e=>w(e.target.value),disabled:J||!he,children:[(0,O.jsx)(`option`,{value:`optimal`,title:`Bakes key animation properties into frames for faster rendering.`,children:`Optimal (Fast)`}),(0,O.jsx)(`option`,{value:`high-fidelity`,title:`Bakes all computed SVG and CSS properties into frames for maximum accuracy.`,children:`High Fidelity (Slow)`})]}),(0,O.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":J||!he,children:he?C===`optimal`?`Optimal (Fast): Bakes key animation properties into frames. Faster export for standard SVGs.`:`High Fidelity (Slow): Bakes all computed SVG and CSS properties into frames for maximum visual accuracy.`:`Capture Method only applies to SVG inputs.`})]})]}),(0,O.jsxs)(`section`,{className:`config-section ${J?`is-locked`:``}`,"aria-disabled":J,children:[(0,O.jsx)(v,{as:`h2`,"aria-disabled":J,children:`4. Metadata`}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`meta-title`,children:`Title`}),(0,O.jsx)(`input`,{type:`text`,id:`meta-title`,value:I.title||``,onChange:e=>L({...I,title:e.target.value}),disabled:J||!Q?.supportsMetadata,placeholder:`Video title`})]}),(0,O.jsxs)(`div`,{className:`input-group`,children:[(0,O.jsx)(`label`,{htmlFor:`meta-comment`,children:`Comment`}),(0,O.jsx)(`textarea`,{id:`meta-comment`,value:I.comment||``,onChange:e=>L({...I,comment:e.target.value}),disabled:J||!Q?.supportsMetadata,placeholder:`Additional notes`,rows:2,className:`textarea-input`})]})]}),W.length>0&&(0,O.jsxs)(`section`,{ref:De,id:`studio-warnings`,className:`config-section ${K?`is-locked`:``}`,"aria-disabled":K,children:[(0,O.jsx)(v,{as:`h2`,"aria-disabled":K,children:`5. Warnings`}),(0,O.jsx)(`div`,{role:`status`,"aria-label":`Warnings`,children:(0,O.jsx)(`ul`,{className:`config-warnings-list`,children:W.map(e=>(0,O.jsx)(`li`,{children:e.message},e.id))})})]})]}),(0,O.jsxs)(v,{as:`div`,className:`render-actions ${K?`is-locked`:``}`.trim(),children:[M&&(0,O.jsx)(`p`,{className:`validation-error`,role:`alert`,children:M}),(0,O.jsxs)(`div`,{className:`render-actions-row`,children:[(0,O.jsx)(i,{variant:`primary`,className:`render-export-btn`,onClick:j,disabled:!q||K||!!M,children:A.isRendering?`Processing...`:`Export ${_.toUpperCase()}`}),W.length>0&&(0,O.jsxs)(`button`,{type:`button`,className:`render-warnings-jump-btn`,onClick:Oe,"aria-label":`View ${W.length} ${W.length===1?`warning`:`warnings`}`,title:`View ${W.length} ${W.length===1?`warning`:`warnings`}`,children:[(0,O.jsx)(s,{size:14,"aria-hidden":`true`}),(0,O.jsx)(`span`,{children:W.length})]})]})]})]})},k.__docgenInfo={description:``,methods:[],displayName:`ConfigPanel`,props:{inputSource:{required:!0,tsType:{name:`union`,raw:`InputSource | null`,elements:[{name:`InputSource`},{name:`null`}]},description:``},onInputSourceChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(
  source: InputSource,
  method: 'file-picker' | 'drag-and-drop'
) => void`,signature:{arguments:[{type:{name:`InputSource`},name:`source`},{type:{name:`union`,raw:`'file-picker' | 'drag-and-drop'`,elements:[{name:`literal`,value:`'file-picker'`},{name:`literal`,value:`'drag-and-drop'`}]},name:`method`}],return:{name:`void`}}},description:``},duration:{required:!0,tsType:{name:`number`},description:``},onDurationChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: number) => void`,signature:{arguments:[{type:{name:`number`},name:`d`}],return:{name:`void`}}},description:``},hold:{required:!0,tsType:{name:`number`},description:``},onHoldChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(h: number) => void`,signature:{arguments:[{type:{name:`number`},name:`h`}],return:{name:`void`}}},description:``},fps:{required:!0,tsType:{name:`number`},description:``},onFpsChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: number) => void`,signature:{arguments:[{type:{name:`number`},name:`f`}],return:{name:`void`}}},description:``},preset:{required:!0,tsType:{name:`ResolutionPreset`},description:``},onPresetChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(p: ResolutionPreset) => void`,signature:{arguments:[{type:{name:`ResolutionPreset`},name:`p`}],return:{name:`void`}}},description:``},scale:{required:!0,tsType:{name:`number`},description:``},onScaleChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(s: number) => void`,signature:{arguments:[{type:{name:`number`},name:`s`}],return:{name:`void`}}},description:``},backgroundColor:{required:!0,tsType:{name:`string`},description:``},onBackgroundColorChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(c: string) => void`,signature:{arguments:[{type:{name:`string`},name:`c`}],return:{name:`void`}}},description:``},format:{required:!0,tsType:{name:`string`},description:``},onFormatChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: string) => void`,signature:{arguments:[{type:{name:`string`},name:`f`}],return:{name:`void`}}},description:``},quality:{required:!0,tsType:{name:`unknown[number]`,raw:`(typeof VIDEO_QUALITY_PRESETS)[number]`},description:``},onQualityChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(q: VideoQualityPreset) => void`,signature:{arguments:[{type:{name:`unknown[number]`,raw:`(typeof VIDEO_QUALITY_PRESETS)[number]`},name:`q`}],return:{name:`void`}}},description:``},isTransparent:{required:!0,tsType:{name:`boolean`},description:``},onIsTransparentChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(t: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`t`}],return:{name:`void`}}},description:``},captureMethod:{required:!0,tsType:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},description:``},onCaptureMethodChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: 'optimal' | 'high-fidelity') => void`,signature:{arguments:[{type:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},name:`m`}],return:{name:`void`}}},description:``},isDragging:{required:!0,tsType:{name:`boolean`},description:``},onIsDraggingChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`d`}],return:{name:`void`}}},description:``},state:{required:!0,tsType:{name:`RenderState`},description:``},onStartRender:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},validationError:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},originalDim:{required:!0,tsType:{name:`signature`,type:`object`,raw:`{
  width?: number;
  height?: number;
  isDimensionsDetected: boolean;
}`,signature:{properties:[{key:`width`,value:{name:`number`,required:!1}},{key:`height`,value:{name:`number`,required:!1}},{key:`isDimensionsDetected`,value:{name:`boolean`,required:!0}}]}},description:``},targetDim:{required:!1,tsType:{name:`signature`,type:`object`,raw:`{ width: number; height: number }`,signature:{properties:[{key:`width`,value:{name:`number`,required:!0}},{key:`height`,value:{name:`number`,required:!0}}]}},description:``},renderedUrl:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},metadata:{required:!0,tsType:{name:`VideoMetadata`},description:``},onMetadataChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: VideoMetadata) => void`,signature:{arguments:[{type:{name:`VideoMetadata`},name:`m`}],return:{name:`void`}}},description:``},loop:{required:!1,tsType:{name:`boolean`},description:``,defaultValue:{value:`true`,computed:!1}},onLoopChange:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(loop: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`loop`}],return:{name:`void`}}},description:``},detectedDuration:{required:!1,tsType:{name:`number`},description:``},onOpenSamples:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onClearSvg:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onUploadError:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(error: string | null) => void`,signature:{arguments:[{type:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},name:`error`}],return:{name:`void`}}},description:``},warnings:{required:!0,tsType:{name:`unknown`},description:``},discoveredFormats:{required:!1,tsType:{name:`unknown`},description:``}}}})))()}var j,M,N,P,F,I,L,R,z,B,V,H,U,W;function G(){return(G=e((()=>{A(),j=t(),M={formatId:`svg`,data:`<svg></svg>`,fileName:`animation.svg`},N={title:`Components/ConfigPanel`,component:k,args:{inputSource:null,onInputSourceChange:e=>console.log(`Input source change`,e.fileName),duration:5,onDurationChange:e=>console.log(`Duration change`,e),hold:0,onHoldChange:e=>console.log(`Hold change`,e),fps:60,onFpsChange:e=>console.log(`FPS change`,e),preset:`original`,onPresetChange:e=>console.log(`Preset change`,e),scale:1,onScaleChange:e=>console.log(`Scale change`,e),backgroundColor:`#ffffff`,onBackgroundColorChange:e=>console.log(`Background color change`,e),format:`webm`,onFormatChange:e=>console.log(`Format change`,e),quality:`high`,onQualityChange:e=>console.log(`Quality change`,e),isTransparent:!1,onIsTransparentChange:e=>console.log(`Is transparent change`,e),captureMethod:`optimal`,onCaptureMethodChange:e=>console.log(`Capture method change`,e),isDragging:!1,onIsDraggingChange:e=>console.log(`Is dragging change`,e),state:{isRendering:!1,status:`Idle`,progress:0},onStartRender:()=>console.log(`Start render`),originalDim:{isDimensionsDetected:!1},renderedUrl:null,metadata:{title:``,comment:``},onMetadataChange:e=>console.log(`Metadata change`,e),loop:!0,onLoopChange:e=>console.log(`Loop change`,e),detectedDuration:5,warnings:[]},decorators:[e=>(0,j.jsx)(`div`,{className:`story-wrapper`,children:(0,j.jsx)(e,{})})]},P={},F={args:{inputSource:M,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},I={args:{inputSource:M,format:`webm`,isTransparent:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},L={args:{inputSource:M,format:`mp4`,isTransparent:!1,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},R={args:{state:{isRendering:!0,status:`Processing...`,progress:45},inputSource:M,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},z={args:{inputSource:M,originalDim:{isDimensionsDetected:!1}}},B={args:{inputSource:M,format:`gif`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},V={args:{inputSource:M,format:`mp4`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},H={args:{inputSource:M,duration:350,detectedDuration:350,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080},warnings:[{id:`long-duration`,message:`Total timeline (350s) exceeds 5 minutes (300s). Browser export may take significant time; consider shortening the timeline or using the CLI/Docker.`}]}},U={args:{inputSource:M,duration:10,detectedDuration:3.5,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},W=[`Default`,`WithSvg`,`TransparentEnabled`,`TransparentDisabled`,`Rendering`,`WithError`,`LoopSupportedAnimated`,`LoopDisabledVideo`,`WithDurationWarning`,`WithCustomDuration`],P.parameters={...P.parameters,docs:{...P.parameters?.docs,source:{originalSource:`{}`,...P.parameters?.docs?.source}}},F.parameters={...F.parameters,docs:{...F.parameters?.docs,source:{originalSource:`{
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
}`,...F.parameters?.docs?.source}}},I.parameters={...I.parameters,docs:{...I.parameters?.docs,source:{originalSource:`{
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
}`,...I.parameters?.docs?.source}}},L.parameters={...L.parameters,docs:{...L.parameters?.docs,source:{originalSource:`{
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
}`,...L.parameters?.docs?.source}}},R.parameters={...R.parameters,docs:{...R.parameters?.docs,source:{originalSource:`{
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
}`,...R.parameters?.docs?.source}}},z.parameters={...z.parameters,docs:{...z.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      isDimensionsDetected: false
    }
  }
}`,...z.parameters?.docs?.source}}},B.parameters={...B.parameters,docs:{...B.parameters?.docs,source:{originalSource:`{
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
}`,...B.parameters?.docs?.source}}},V.parameters={...V.parameters,docs:{...V.parameters?.docs,source:{originalSource:`{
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
}`,...V.parameters?.docs?.source}}},H.parameters={...H.parameters,docs:{...H.parameters?.docs,source:{originalSource:`{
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
    },
    warnings: [{
      id: 'long-duration',
      message: 'Total timeline (350s) exceeds 5 minutes (300s). Browser export may take significant time; consider shortening the timeline or using the CLI/Docker.'
    }]
  }
}`,...H.parameters?.docs?.source}}},U.parameters={...U.parameters,docs:{...U.parameters?.docs,source:{originalSource:`{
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
}`,...U.parameters?.docs?.source}}}})))()}G();export{P as Default,V as LoopDisabledVideo,B as LoopSupportedAnimated,R as Rendering,L as TransparentDisabled,I as TransparentEnabled,U as WithCustomDuration,H as WithDurationWarning,z as WithError,F as WithSvg,W as __namedExportsOrder,N as default};