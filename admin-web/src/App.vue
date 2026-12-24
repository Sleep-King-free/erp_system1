<script setup lang="ts">
import {useRouter} from 'vue-router'
import {useSession} from './api'
const session=useSession(), router=useRouter()
function exit(){session.signOut();void router.replace('/login')}
</script>
<template>
  <header v-if="session.user">
    <div class="wrap bar">
      <div class="brand"><b class="symbol">◒</b>智企盈辉</div><span>管理后台</span>
      <nav aria-label="管理模块">
        <router-link to="/">客户档案</router-link>
        <router-link to="/audit">待审核报告</router-link>
        <router-link to="/documents">单据台账</router-link>
      </nav>
      <div class="account">{{session.user.username}}　<button @click="exit">退出登录</button></div>
    </div>
  </header>
  <router-view />
</template>
<style scoped>
nav{display:flex;gap:6px;margin-left:16px}
nav a{color:#c4ded6;text-decoration:none;padding:8px 14px;border-radius:8px;white-space:nowrap}
nav a:hover,nav .router-link-exact-active{background:#ffffff20;color:white}
@media(max-width:960px){
  #app > header .bar{flex-wrap:wrap;height:auto;padding:12px 0}
  nav{order:3;width:100%;margin:2px 0 0}
  nav a{flex:1;text-align:center;font-size:14px;padding:8px 2px}
}
</style>
