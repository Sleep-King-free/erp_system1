import {createApp} from 'vue'
import {createPinia} from 'pinia'
import {createRouter, createWebHashHistory} from 'vue-router'
import {ElButton,ElInput,ElSelect,ElOption,ElPagination,ElDrawer,ElEmpty,ElAlert,ElSkeleton} from 'element-plus'
import 'element-plus/dist/index.css'
import './style.css'
import App from './App.vue'
import Login from './Login.vue'
import Customers from './Customers.vue'
import Documents from './Documents.vue'
import AuditTasks from './AuditTasks.vue'
import {useSession,expired} from './api'

const app=createApp(App)
app.use(createPinia())
for(const c of [ElButton,ElInput,ElSelect,ElOption,ElPagination,ElDrawer,ElEmpty,ElAlert,ElSkeleton]) app.component(c.name!,c)
const router=createRouter({history:createWebHashHistory(),routes:[
  {path:'/login',component:Login},{path:'/',component:Customers},
  {path:'/audit',component:AuditTasks},
  {path:'/documents',component:Documents},{path:'/:pathMatch(.*)*',redirect:'/'}
]})
router.beforeEach(to=>{
  if(!useSession().user && to.path!='/login') return '/login'
  if(to.path==='/audit' && useSession().user?.role!=='ADMIN') return '/'
  if(useSession().user && to.path==='/login') return '/'
})
expired.value=()=>{useSession().signOut('登录已过期，请重新登录。');void router.replace('/login')}
app.use(router).mount('#app')
