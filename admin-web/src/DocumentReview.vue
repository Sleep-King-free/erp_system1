<script setup lang="ts">
import {onMounted,onUnmounted,ref} from 'vue'
import {api,message} from './api'
import {money,statusName,type Review} from './documents'

const props=defineProps<{id:number}>()
defineEmits<{close:[]}>()
const doc=ref<Review>(),error=ref('')
const controller=new AbortController()
async function read(){
  error.value=''
  try{
    const {data}=await api.get<Review>('/admin/documents/'+props.id,{signal:controller.signal})
    if(data?.id!==props.id || !Array.isArray(data.items) || !data.line_notes)
      throw Error('详情与所选单据不匹配，请刷新列表。')
    doc.value=data
  }catch(e){
    if(!controller.signal.aborted) error.value=message(e)
  }
}
onMounted(read)
onUnmounted(()=>controller.abort())
</script>
<template>
<el-drawer :model-value="true" title="单据核对 · 只读" size="min(580px,100%)" @closed="$emit('close')">
  <div v-if="error" class="err" role="alert">{{error}} <button @click="read">重试</button></div>
  <el-skeleton v-else-if="!doc" :rows="7" animated/>
  <template v-else>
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
.totals{display:grid;grid-template-columns:1fr 1fr;gap:12px;background:#e7f2ed}
.totals strong{display:block;font-size:19px}
.totals p{grid-column:1/-1}
.record p{font-size:14px;color:#506960;margin-top:6px}
.record .warning{color:#924708;font-weight:600}
h3{margin-bottom:10px}
dd{white-space:pre-wrap}
</style>
