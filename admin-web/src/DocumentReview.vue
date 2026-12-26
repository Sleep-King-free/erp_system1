<script setup lang="ts">
import {onMounted,onUnmounted,ref} from 'vue'
import {isAxiosError} from 'axios'
import {api,message,useSession} from './api'
import {documentDraft,documentPayload,money,statusName,type Review} from './documents'

const props=defineProps<{id:number;edit:boolean}>()
const emit=defineEmits<{close:[];refresh:[]}>()
const session=useSession()
const draft=ref<ReturnType<typeof documentDraft>>()
const saving=ref(false),blocked=ref(false),issue=ref(''),notice=ref('')
const doc=ref<Review>(),error=ref('')
const controller=new AbortController()
function start(){
  if(!doc.value || saving.value) return
  draft.value=documentDraft(doc.value)
  issue.value=notice.value=''
  blocked.value=false
}
async function read(edit=props.edit){
  error.value=''
  draft.value=undefined
  doc.value=undefined
  try{
    const {data}=await api.get<Review>('/admin/documents/'+props.id,{signal:controller.signal})
    if(data?.id!==props.id || !Array.isArray(data.items) || !data.line_notes)
      throw Error('详情与所选单据不匹配，请刷新列表。')
    doc.value=data
    if(edit) start()
  }catch(e){
    if(!controller.signal.aborted) error.value=message(e)
  }
}
async function save(){
  if(!draft.value || !doc.value || saving.value || blocked.value) return
  issue.value=''
  saving.value=true
  let sent=false
  try{
    if(session.user?.role!=='ADMIN') throw Error('仅管理员可以修改单据。')
    const revision=doc.value.revision
    if(!revision) throw Error('未取得单据版本，请刷新后重试。')
    const body=documentPayload(draft.value)
    sent=true
    const {data}=await api.put<Review>('/admin/documents/'+props.id,body,{params:{revision}})
    if(controller.signal.aborted) return
    if(data?.id!==props.id || !data.revision || !Array.isArray(data.items) || !data.line_notes)
      throw Error('未收到有效单据。')
    doc.value=data
    draft.value=undefined
    notice.value='已保存修改，明细未变。'
    emit('refresh')
  }catch(e){
    if(controller.signal.aborted) return
    const code=isAxiosError(e)?e.response?.status:undefined
    if(code===409) issue.value='单号重复或保存冲突，请核对单号。'
    else if(code===422) issue.value='请核对日期、金额及必填字段。'
    else if(code===412){
      blocked.value=true
      issue.value='单据已被其他人修改，本次未保存。请保留需要的内容后重新读取。'
    }else if(sent && (!code || code>=500)){
      blocked.value=true
      issue.value='未确认保存结果，请重新读取单据核对。'
    }else issue.value=message(e)
    if(blocked.value) emit('refresh')
  }finally{saving.value=false}
}
onMounted(()=>read())
onUnmounted(()=>controller.abort())
</script>
<template>
<el-drawer :model-value="true" :title="draft?'编辑单据 · #'+id:'单据核对'" size="min(580px,100%)"
  :show-close="!saving" :close-on-click-modal="!draft" :close-on-press-escape="!draft" @closed="emit('close')">
  <div v-if="error" class="err" role="alert">{{error}} <button @click="read()">重试</button></div>
  <el-skeleton v-else-if="!doc" :rows="7" animated/>
  <form v-else-if="draft" @submit.prevent="save">
    <label for="partner">往来单位（必填）</label>
    <el-input id="partner" v-model="draft.partner_name" maxlength="100" :disabled="saving"/>
    <div class="pair">
      <div><label for="doc-type">单据类型（必填）</label>
        <el-input id="doc-type" v-model="draft.document_type" maxlength="20" :disabled="saving"/></div>
      <div><label for="doc-no">单号</label>
        <el-input id="doc-no" v-model="draft.document_no" maxlength="50" :disabled="saving"/></div>
      <div><label for="doc-date">单据日期</label>
        <el-input id="doc-date" type="date" v-model="draft.document_date" min="0001-01-01" max="9999-12-31" :disabled="saving"/></div>
      <div><label for="doc-status">确认状态</label>
        <el-select id="doc-status" v-model="draft.status" size="large" :disabled="saving">
          <el-option value="PENDING" label="待确认"/><el-option value="CONFIRMED" label="已确认"/>
        </el-select></div>
    </div>
    <label for="amount">单据合计（元）</label>
    <el-input id="amount" v-model="draft.total_amount" inputmode="decimal" placeholder="留空表示待补" :disabled="saving"/>
    <p class="hint">明细合计 {{doc.item_total==null?'无法汇总':money(doc.item_total)}}。修改单据合计不会改动明细。</p>
    <label for="remark">备注</label>
    <el-input id="remark" type="textarea" v-model="draft.remark" :rows="2" :disabled="saving"/>
    <p v-if="issue" class="err" role="alert">{{issue}}</p>
    <div class="bar">
      <el-button :disabled="saving" @click="blocked?emit('close'):draft=undefined">取消</el-button>
      <el-button v-if="blocked" type="primary" @click="read(true)">放弃草稿并重读</el-button>
      <el-button v-else type="primary" native-type="submit" :loading="saving">保存修改</el-button>
    </div>
  </form>
  <template v-else>
    <div class="bar"><span role="status">{{notice}}</span><el-button class="end" @click="start">编辑单据</el-button></div>
    <h2>{{doc.partner_name||'未填写往来单位'}}</h2>
    <div class="bar">{{doc.document_type}} <span class="badge" :class="{vip:doc.status==='PENDING'}">{{statusName(doc.status)}}</span></div>
    <dl>
      <dt>单号</dt><dd>{{doc.document_no||'无单号 · #'+doc.id}}</dd>
      <dt>单据日期</dt><dd>{{doc.document_date||'未填写'}}</dd>
      <dt>录入时间</dt><dd>{{doc.created_at?.replace('T',' ').slice(0,16)}}</dd>
      <dt>备注</dt><dd>{{doc.remark||'—'}}</dd>
    </dl>
    <section class="record totals">
      <div>单据合计<strong>{{money(doc.total_amount)}}</strong></div>
      <div>明细合计<strong>{{doc.item_total==null?'无法汇总':money(doc.item_total)}}</strong></div>
      <p v-if="!doc.items.length">这张单没有明细，无法比较合计。</p>
      <p v-else-if="doc.item_total==null">明细有无效行或缺少金额，暂不计算差额。</p>
      <p v-else-if="doc.difference==null">单据合计待补，暂不计算差额。</p>
      <p v-else-if="Number(doc.difference)!==0" class="warning">单据合计减去明细合计为 {{money(doc.difference)}}，请核对原单。</p>
      <p v-else>单据合计与明细合计一致。</p>
    </section>
    <h3>明细（{{doc.items.length}} 行）</h3>
    <article class="record" v-for="item in doc.items" :key="item.id">
      <div class="bar">
        <strong>{{item.line_no}} · {{item.product_name||'未填品名'}}</strong>
        <strong class="end">{{money(item.amount)}}</strong>
      </div>
      <p>{{item.spec ? item.spec+' · ' : ''}}{{item.quantity??'待补'}} {{item.unit||''}} × {{money(item.unit_price)}}</p>
      <p v-if="item.remark">{{item.remark}}</p>
      <p v-if="doc.line_notes[item.id]" class="warning">{{doc.line_notes[item.id]}}</p>
    </article>
  </template>
</el-drawer>
</template>
<style scoped>
form{width:100%}
form>label:first-child{margin-top:0}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 14px}
form .el-input{height:40px}
form .el-button{margin:18px 0 0;flex:1}
.hint,.err{font-size:14px;line-height:1.6;margin-top:8px}
.hint{color:#526b62}
[role=status]{color:#116954}
@media(max-width:440px){.pair{grid-template-columns:1fr}form label{margin:12px 0 5px}}
.totals{display:grid;grid-template-columns:1fr 1fr;gap:12px;background:#e7f2ed}
.totals strong{display:block;font-size:19px}
.totals p{grid-column:1/-1}
.record p{font-size:14px;color:#506960;margin-top:6px}
.record .warning{color:#924708;font-weight:600}
h3{margin-bottom:10px}
dd{white-space:pre-wrap}
</style>
