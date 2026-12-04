import{n as e}from"./rolldown-runtime-sJBDdmOt.js";import{t}from"./react-BGJ90fIb.js";import{t as n}from"./StarButton-Be4QUheQ.js";import{t as r}from"./jsx-runtime-MKhVqBIO.js";import{n as i,t as a}from"./Button-1riBOttM.js";import{i as o,r as s}from"./discoverFormats-DZhB0nYJ.js";import{i as c,r as l}from"./constants-o8khS7Sb.js";import{n as u,t as d}from"./analytics-QKvnbEzB.js";import{E as f,O as p,h as m,i as h,u as g}from"./fa-DV2U8AZF.js";import{t as _}from"./StarButton-zPrD5G-q.js";var v,y;function b(){return(b=e((()=>{v=async e=>{let t=await(await fetch(e)).blob();return new Promise((e,n)=>{let r=new FileReader;r.onloadend=()=>e(r.result),r.onerror=n,r.readAsDataURL(t)})},y=async e=>{try{let t=await v(e);return await navigator.clipboard.writeText(t),!0}catch(e){return console.error(`Clipboard copy data-url failed:`,e),!1}}})))()}var x,S,C;function w(){return(w=e((()=>{x=t(),i(),_(),p(),d(),l(),b(),s(),S=r(),C=({fileName:e,fileSize:t,renderedUrl:r,mimeType:i,format:s,isTransparent:l,loop:d,onDownload:p,onBack:_,onCopyOverride:v})=>{let[b,C]=(0,x.useState)(`idle`),w=async()=>{C(`idle`);let e=await(v||y)(r);u(`copy-data-url`,{success:e,...s?{format:s}:{},...typeof l==`boolean`?{isTransparent:l}:{}}),e?(C(`success`),setTimeout(()=>C(`idle`),2e3)):(C(`error`),setTimeout(()=>C(`idle`),2e3))},T=()=>b===`success`?(0,S.jsx)(h,{className:`icon-success`}):b===`error`?(0,S.jsx)(f,{className:`icon-error`}):(0,S.jsx)(g,{}),E=o(i);return(0,S.jsxs)(`div`,{className:`success-card`,children:[(0,S.jsxs)(`header`,{className:`success-header`,children:[(0,S.jsx)(`div`,{className:`success-icon`,"aria-hidden":`true`,children:(0,S.jsx)(h,{})}),(0,S.jsx)(`h3`,{children:`Render Complete`}),(0,S.jsxs)(`p`,{className:`success-meta`,children:[e,` • `,t]})]}),(0,S.jsx)(`div`,{className:`success-preview ${l?`success-preview--transparent`:``}`.trim(),children:E?(0,S.jsx)(`img`,{src:r,alt:`Rendered animation preview`}):(0,S.jsxs)(`video`,{src:r,controls:!0,autoPlay:!0,loop:d!==!1,preload:`none`,"data-testid":`video-preview`,children:[(0,S.jsx)(`track`,{kind:`captions`,srcLang:`en`,label:`English`,default:!0}),`Your browser does not support the video tag.`]})}),(0,S.jsxs)(`div`,{className:`success-actions`,children:[(0,S.jsx)(a,{variant:`primary`,onClick:p,children:`Download`}),(0,S.jsxs)(a,{variant:`outline`,onClick:w,className:`copy-button copy-button--${b}`,children:[T(),`Copy Data URL`]}),(0,S.jsx)(a,{variant:`secondary`,onClick:_,children:`Back to Studio`})]}),(0,S.jsxs)(`div`,{className:`success-support`,children:[(0,S.jsx)(`span`,{className:`success-support__prompt`,children:`Enjoying SVG to Video?`}),(0,S.jsxs)(`div`,{className:`success-support__actions`,children:[(0,S.jsx)(n,{size:`small`,location:`success-view`,celebrate:!0}),(0,S.jsxs)(`a`,{href:c.funding.url,target:`_blank`,rel:`noopener noreferrer`,className:`success-sponsor-btn`,onClick:()=>{u(`click-sponsor`,{location:`success-view`})},children:[(0,S.jsx)(m,{className:`icon-heart`,"aria-hidden":`true`}),(0,S.jsx)(`span`,{children:`Sponsor me on GitHub ↗`})]})]})]})]})},C.__docgenInfo={description:``,methods:[],displayName:`SuccessView`,props:{fileName:{required:!0,tsType:{name:`string`},description:``},fileSize:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},renderedUrl:{required:!0,tsType:{name:`string`},description:``},mimeType:{required:!0,tsType:{name:`string`},description:``},format:{required:!1,tsType:{name:`string`},description:``},isTransparent:{required:!1,tsType:{name:`boolean`},description:``},loop:{required:!1,tsType:{name:`boolean`},description:``},onDownload:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onBack:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onCopyOverride:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(url: string) => Promise<boolean>`,signature:{arguments:[{type:{name:`string`},name:`url`}],return:{name:`Promise`,elements:[{name:`boolean`}],raw:`Promise<boolean>`}}},description:``}}}})))()}var T,E,D,O,k,A,j,M,N,P;function F(){return(F=e((()=>{w(),{userEvent:T,within:E,fn:D}=__STORYBOOK_MODULE_TEST__,O={title:`Components/SuccessView`,component:C,args:{fileName:`animation.mp4`,fileSize:`2.5 MB`,renderedUrl:`data:video/mp4;base64,AAAAIGZ0eXBpc29tAAAAAG1wNDJpc29tAAAAAG1kYXQ=`,mimeType:`video/mp4`,onDownload:D(),onBack:D(),onCopyOverride:D()}},k={},A={args:{onCopyOverride:async()=>(await new Promise(e=>setTimeout(e,500)),!0)},play:async({canvasElement:e})=>{let t=E(e).getByRole(`button`,{name:/Copy Data URL/i});await T.click(t)}},j={args:{onCopyOverride:async()=>(await new Promise(e=>setTimeout(e,500)),!1)},play:async({canvasElement:e})=>{let t=E(e).getByRole(`button`,{name:/Copy Data URL/i});await T.click(t)}},M={args:{fileName:`animation.png`,mimeType:`image/png`,renderedUrl:`data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7`}},N={args:{fileName:`animation.gif`,mimeType:`image/gif`,renderedUrl:`data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7`}},P=[`Default`,`CopySuccess`,`CopyError`,`APNG`,`GIF`],k.parameters={...k.parameters,docs:{...k.parameters?.docs,source:{originalSource:`{}`,...k.parameters?.docs?.source}}},A.parameters={...A.parameters,docs:{...A.parameters?.docs,source:{originalSource:`{
  args: {
    onCopyOverride: async () => {
      // Simulate network delay
      await new Promise(resolve => setTimeout(resolve, 500));
      return true;
    }
  },
  play: async ({
    canvasElement
  }) => {
    const canvas = within(canvasElement);
    const copyBtn = canvas.getByRole('button', {
      name: /Copy Data URL/i
    });
    await userEvent.click(copyBtn);
  }
}`,...A.parameters?.docs?.source}}},j.parameters={...j.parameters,docs:{...j.parameters?.docs,source:{originalSource:`{
  args: {
    onCopyOverride: async () => {
      // Simulate network delay
      await new Promise(resolve => setTimeout(resolve, 500));
      return false;
    }
  },
  play: async ({
    canvasElement
  }) => {
    const canvas = within(canvasElement);
    const copyBtn = canvas.getByRole('button', {
      name: /Copy Data URL/i
    });
    await userEvent.click(copyBtn);
  }
}`,...j.parameters?.docs?.source}}},M.parameters={...M.parameters,docs:{...M.parameters?.docs,source:{originalSource:`{
  args: {
    fileName: 'animation.png',
    mimeType: 'image/png',
    renderedUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  }
}`,...M.parameters?.docs?.source}}},N.parameters={...N.parameters,docs:{...N.parameters?.docs,source:{originalSource:`{
  args: {
    fileName: 'animation.gif',
    mimeType: 'image/gif',
    renderedUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  }
}`,...N.parameters?.docs?.source}}}})))()}F();export{M as APNG,j as CopyError,A as CopySuccess,k as Default,N as GIF,P as __namedExportsOrder,O as default};