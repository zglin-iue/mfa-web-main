import { createRouter, createWebHashHistory } from "vue-router"

const globeMap = () => import("@/views/globeMap/index.vue")

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: "/",
      redirect: "/globeMap",
      component: globeMap,
    },

    {
      path: "/globeMap",
      component: globeMap,
    },

    {
      path: "/:pathMatch(.*)",
      redirect: "/",
    },
  ],
})

export default router
