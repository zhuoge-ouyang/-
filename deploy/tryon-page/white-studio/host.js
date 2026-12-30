// 和 AI 试衣工作台的接头。接入网站时新加的文件，三维取景、摆姿、提示词都是甲方原版。
// 白棚开在工作台页面的 iframe 里：Key、发给 AI 的请求、存作品都由外层 src/white-studio.js 负责。
// 单独打开这个网页时没有外层，host 是 null：能取景、摆姿、试拍，不能生成成片。
let outer=null
try{if(window.parent!==window)outer=window.parent.WhiteStudioHost??null}catch{}
export const host=outer
