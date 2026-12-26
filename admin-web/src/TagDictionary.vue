<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue'
import {api,message,useSession} from './api'
import {change,dictionary,preview,type Dictionary,type Draft,type Kind} from './tagRules'

defineEmits<{close:[]}>()
const session=useSession()
const state=ref<Dictionary>({tags:[],rules:[]})
const kind=ref<Kind>('tag'), query=ref(''), sample=ref('')
const draft=ref<Draft>(), busy=ref(false), ready=ref(false)
const error=ref(''), notice=ref(''), confirmation=ref('')
const controller=new AbortController()
const tagMode=computed(()=>kind.value==='tag')
const noun=computed(()=>tagMode.value?'标签':'规则')
const names=computed(()=>new Map(state.value.tags.map(t=>[t.id,t.name])))
const result=computed(()=>preview(state.value,sample.value))
const rows=computed(()=>{
  const {tags,rules}=state.value
  const counts=new Map<number,number>()
  for(const rule of rules) counts.set(rule.tag_id,(counts.get(rule.tag_id)||0)+1)
  const list=tagMode.value
    ? tags.map(t=>({id:t.id,text:t.name,detail:t.category||'未分类',count:counts.get(t.id)||0}))
    : rules.map(r=>({id:r.id,text:r.keyword,detail:names.value.get(r.tag_id)||'关联标签不存在',count:0}))
  const q=query.value.trim().toLowerCase()
  return list.filter(r=>[r.text,r.detail].some(s=>s.toLowerCase().includes(q)))
})
function checkAdmin(){
  if(controller.signal.aborted || session.user?.role!=='ADMIN') throw Error('仅管理员可管理标签。')
}
async function read(){
  checkAdmin()
  const [tags,rules]=await Promise.all(['/tags','/tag-rules'].map(url=>api.get(url,{signal:controller.signal})))
  checkAdmin()
  return dictionary(tags.data,rules.data)
}
async function load(){
  if(busy.value) return
  busy.value=true
  ready.value=false
  error.value=notice.value=''
  try{
    state.value=await read()
    ready.value=true
  }catch(e){error.value=message(e)}
  finally{busy.value=false}
}
function switchTo(next:Kind){
  kind.value=next
  query.value=notice.value=error.value=''
}
function edit(id?:number,remove=false){
  const tag=state.value.tags.find(t=>t.id===id)
  const rule=state.value.rules.find(r=>r.id===id)
  draft.value={id,remove,kind:kind.value,text:(tagMode.value?tag?.name:rule?.keyword)??'',
    category:tag?.category??'',target:rule?.tag_id}
  error.value=notice.value=confirmation.value=''
}
async function save(){
  const d=draft.value
  if(!d || busy.value || !ready.value || (d.remove && confirmation.value!==String(d.id))) return
  busy.value=true
  error.value=''
  let sent=false, saved=false
  try{
    change(state.value,state.value,d)
    const latest=await read()
    const request=change(state.value,latest,d)
    checkAdmin()
    sent=true
    const response=await api.request(request)
    if(request.method==='DELETE'?response.status!==204:
      !Number.isSafeInteger(response.data?.id) || response.data.id<=0 || (d.id && response.data.id!==d.id))
      throw Error('未收到有效的保存结果。')
    saved=true
    notice.value=noun.value+(d.remove?'已删除':'已保存')
    draft.value=undefined
    query.value=''
    state.value=await read()
  }catch(e){
    if(sent){
      ready.value=false
      draft.value=undefined
      error.value=saved?'保存成功，但重新读取失败，请刷新。':
        '未确认操作结果，请先刷新核对。'+(d.remove && d.kind==='tag'?'标签可能仍被客户使用。':'')+message(e)
    }else error.value=message(e)
  }finally{busy.value=false}
}
onMounted(load)
onUnmounted(()=>controller.abort())
</script>

<template>
  <el-drawer :model-value="true" title="标签与关键词规则" size="min(540px,100%)"
    :before-close="(done:()=>void)=>{if(!busy) done()}" @closed="$emit('close')">
    <div v-if="ready && !draft" class="bar tabs">
      <button :aria-pressed="tagMode" @click="switchTo('tag')">标签 {{state.tags.length}}</button>
      <button :aria-pressed="!tagMode" @click="switchTo('rule')">关键词规则 {{state.rules.length}}</button>
      <button class="link end" @click="load">刷新</button>
    </div>
    <p v-if="error" role="alert" class="err">{{error}}
      <button v-if="!ready" class="link" :disabled="busy" @click="load">重新读取</button>
    </p>
    <p v-else-if="notice" role="status" class="success">{{notice}}</p>
    <el-skeleton v-if="!ready && busy" animated/>
    <form v-if="draft" class="editor" @submit.prevent="save">
      <h2>{{draft.remove?'删除':draft.id?'编辑':'新增'}}{{noun}}</h2>
      <template v-if="draft.remove">
        <p>即将删除{{noun}} #{{draft.id}}「{{draft.text}}」{{tagMode?'':' → '+names.get(draft.target!)}}。此操作无法撤销。</p>
        <label for="confirm-id">输入编号 {{draft.id}} 确认删除</label>
        <el-input id="confirm-id" v-model="confirmation" :disabled="busy" autocomplete="off"/>
      </template>
      <template v-else>
        <label for="tag-text">{{tagMode?'标签名称':'关键词'}}</label>
        <el-input id="tag-text" v-model="draft.text" :maxlength="tagMode?50:100" :disabled="busy" show-word-limit/>
        <template v-if="tagMode">
          <label for="tag-category">分类（选填）</label>
          <el-input id="tag-category" v-model="draft.category" maxlength="50" :disabled="busy"/>
        </template>
        <template v-else>
          <label for="target-tag">命中时添加标签</label>
          <el-select id="target-tag" v-model="draft.target" filterable :disabled="busy" placeholder="选择标签">
            <el-option v-for="t in state.tags" :key="t.id" :label="t.name" :value="t.id"/>
          </el-select>
        </template>
      </template>
      <div class="bar">
        <el-button :disabled="busy" @click="draft=undefined;error=''">取消</el-button>
        <el-button native-type="submit" :loading="busy" :type="draft.remove?'danger':'primary'"
          :disabled="draft.remove && confirmation!==String(draft.id)">{{draft.remove?'确认删除':'保存'}}</el-button>
      </div>
    </form>
    <template v-else-if="ready">
      <div class="bar search">
        <el-input v-model="query" clearable :placeholder="tagMode?'搜索名称或分类':'搜索关键词或标签'" aria-label="搜索标签或规则"/>
        <el-button type="primary" :disabled="!tagMode && !state.tags.length" @click="edit()">新增{{noun}}</el-button>
      </div>
      <div v-if="!tagMode" class="preview">
        <strong>试一试自动打标</strong>
        <p>输入模拟对话，按原文包含关键词匹配，区分大小写。仅在本页试算。</p>
        <el-input v-model="sample" clearable maxlength="500" placeholder="例：下季度准备扩产" aria-label="模拟对话"/>
        <div aria-live="polite">
          <template v-if="sample">
            <p>{{result.hits.length?'命中 '+result.hits.length+' 个标签':'未命中有效标签'}}</p>
            <ul v-if="result.hits.length">
              <li v-for="hit in result.hits" :key="hit.id">
                <strong>{{hit.name}}</strong>
                <span v-for="rule in hit.reasons" :key="rule.id">#{{rule.id}}「{{rule.keyword}}」</span>
              </li>
            </ul>
            <p v-for="rule in result.missing" :key="rule.id" class="err">
              规则 #{{rule.id}}「{{rule.keyword}}」匹配，但关联标签 #{{rule.tag_id}} 不存在。
            </p>
          </template>
        </div>
      </div>
      <p v-if="!tagMode && !state.tags.length" class="note">请先新增标签，再设置关键词规则。</p>
      <el-empty v-if="!rows.length" :description="query?'没有匹配的结果':'暂无'+noun"/>
      <div v-for="row in rows" :key="row.id" class="record bar">
        <div class="info">
          <strong>{{row.text||'空关键词'}}</strong>
          <small>{{tagMode?'':'添加标签 · '}}{{row.detail}}{{tagMode?' · '+row.count+' 条规则':''}}</small>
        </div>
        <button class="link end" :aria-label="'编辑'+noun+' '+row.text" @click="edit(row.id)">编辑</button>
        <button class="remove" :aria-label="'删除'+noun+' '+row.text" :disabled="row.count>0" :title="row.count?'请先调整关联规则':''" @click="edit(row.id,true)">删除</button>
      </div>
    </template>
  </el-drawer>
</template>
<style scoped>
.tabs{border-bottom:1px solid #dfe9e6;margin-bottom:16px;gap:12px}
.tabs button{padding:8px 0;border-bottom:3px solid transparent}
.tabs [aria-pressed=true]{color:#116954;border-color:#116954;font-weight:600}
.search,.success,.err,.preview{margin:0 0 16px}
.success{color:#116954}
.info{min-width:0}
small{display:block}
.record{gap:12px;flex-wrap:wrap;padding:12px}
.record .info{flex:1 1 100px}
.record button{flex-shrink:0;min-width:52px;min-height:44px;border-radius:8px}
.record .link{background:#e0eee9}
.record button:focus-visible{outline:2px solid #116954;outline-offset:2px}
.record .remove:not(:disabled):hover{background:#ffebe7}
.remove{color:#ad3425}
.remove:disabled{color:#798784;cursor:not-allowed}
.editor{width:100%}
.editor .bar{margin-top:18px}
.editor .el-button{margin:0}
.preview{padding:14px;border:1px solid #cee4db;border-radius:10px}
.preview p{font-size:13px;color:#47685d;margin:6px 0}
.preview ul{list-style:none;margin:0;padding:0}
.preview li{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;margin-top:6px}
.preview span{font-size:13px;color:#116954}
.preview li,.preview p{overflow-wrap:anywhere}
.preview p.err{color:#ad3425}
</style>
