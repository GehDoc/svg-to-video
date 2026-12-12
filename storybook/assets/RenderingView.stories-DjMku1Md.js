import{n as e}from"./rolldown-runtime-Dxh6kD9_.js";import{D as t,et as n}from"./iframe-AdoMbfgy.js";import{n as r,t as i}from"./ErrorView-mEA1PLpi.js";import{n as a,t as o}from"./MetaDisplay-CkaawSPH.js";import{n as s,t as c}from"./ProgressOverlay-BhCRSJ4U.js";import{n as l,t as u}from"./RendererMonitor-BcVCU__A.js";var d,f;function p(){return(p=e((()=>{l(),s(),a(),r(),d=t(),f=({state:e,inputSource:t,originalDim:n,targetDim:r,rendererRef:a,backgroundColor:s,isTransparent:l,onCancel:f,onClearError:p})=>{let m=e.status.startsWith(`Error:`);return(0,d.jsx)(`div`,{className:`rendering-view`,children:m?(0,d.jsx)(i,{message:e.status,onClose:p}):(0,d.jsxs)(d.Fragment,{children:[(0,d.jsx)(u,{rendererRef:a,inputSource:t,width:r.width,height:r.height,backgroundColor:s,isTransparent:l,isRendering:e.isRendering}),(0,d.jsx)(c,{status:e.isRendering?e.status:`Ready to Export`,progress:e.isRendering?e.progress:void 0,onCancel:e.isRendering?f:void 0,children:(0,d.jsx)(o,{meta:e.meta,dimensions:{width:n.width,height:n.height,targetWidth:r.width,targetHeight:r.height}})})]})})},f.__docgenInfo={description:``,methods:[],displayName:`RenderingView`,props:{state:{required:!0,tsType:{name:`RenderState`},description:``},inputSource:{required:!0,tsType:{name:`union`,raw:`InputSource | null`,elements:[{name:`InputSource`},{name:`null`}]},description:``},originalDim:{required:!0,tsType:{name:`signature`,type:`object`,raw:`{ width: number; height: number }`,signature:{properties:[{key:`width`,value:{name:`number`,required:!0}},{key:`height`,value:{name:`number`,required:!0}}]}},description:``},targetDim:{required:!0,tsType:{name:`signature`,type:`object`,raw:`{ width: number; height: number }`,signature:{properties:[{key:`width`,value:{name:`number`,required:!0}},{key:`height`,value:{name:`number`,required:!0}}]}},description:``},rendererRef:{required:!0,tsType:{name:`ReactRefObject`,raw:`React.RefObject<AnimationRendererHandle | null>`,elements:[{name:`union`,raw:`AnimationRendererHandle | null`,elements:[{name:`AnimationRendererHandle`},{name:`null`}]}]},description:``},backgroundColor:{required:!0,tsType:{name:`string`},description:``},isTransparent:{required:!0,tsType:{name:`boolean`},description:``},onCancel:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onClearError:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``}}}})))()}var m,h,g,_,v,y,b;function x(){return(x=e((()=>{p(),m=n(),h=t(),g={title:`Components/RenderingView`,component:f,args:{state:{isRendering:!1,status:`Ready to Export`,progress:0,meta:void 0},inputSource:{formatId:`svg`,fileName:`sample.svg`,data:`
      <svg viewBox="0 0 500 500" xmlns="http://www.w3.org/2000/svg">
        <rect width="500" height="500" fill="#f8fafc" />
        <circle cx="250" cy="250" r="120" fill="#6366f1" opacity="0.8" />
        <text x="250" y="260" font-family="sans-serif" font-size="40" font-weight="bold" text-anchor="middle" fill="white">SVG</text>
      </svg>
    `},originalDim:{width:500,height:500},targetDim:{width:1e3,height:1e3},backgroundColor:`#ffffff`,isTransparent:!1,onCancel:()=>console.log(`Cancel`),onClearError:()=>console.log(`Clear Error`)},render:e=>{let t=(0,m.createRef)();return(0,h.jsx)(f,{...e,rendererRef:t})}},_={args:{state:{isRendering:!0,status:`Processing...`,progress:45,meta:{originalSize:`500x500`,finalSize:`1920x1080`,codec:`h264`,eta:12}}}},v={args:{state:{isRendering:!1,status:`Ready to Export`,progress:0,meta:void 0},originalDim:{width:500,height:500},targetDim:{width:1e3,height:1e3}}},y={args:{state:{isRendering:!1,status:`Error: Failed to render`,progress:0,meta:void 0}}},b=[`Rendering`,`IdleWithSvg`,`ErrorState`],_.parameters={..._.parameters,docs:{..._.parameters?.docs,source:{originalSource:`{
  args: {
    state: {
      isRendering: true,
      status: 'Processing...',
      progress: 45,
      meta: {
        originalSize: '500x500',
        finalSize: '1920x1080',
        codec: 'h264',
        eta: 12
      }
    }
  }
}`,..._.parameters?.docs?.source}}},v.parameters={...v.parameters,docs:{...v.parameters?.docs,source:{originalSource:`{
  args: {
    state: {
      isRendering: false,
      status: 'Ready to Export',
      progress: 0,
      meta: undefined
    },
    originalDim: {
      width: 500,
      height: 500
    },
    targetDim: {
      width: 1000,
      height: 1000
    }
  }
}`,...v.parameters?.docs?.source}}},y.parameters={...y.parameters,docs:{...y.parameters?.docs,source:{originalSource:`{
  args: {
    state: {
      isRendering: false,
      status: 'Error: Failed to render',
      progress: 0,
      meta: undefined
    }
  }
}`,...y.parameters?.docs?.source}}}})))()}x();export{y as ErrorState,v as IdleWithSvg,_ as Rendering,b as __namedExportsOrder,g as default};