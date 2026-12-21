import { defineWebPlugin } from "@daive/sdk/web"
import { ListTodo } from "lucide-react"
import { LinearMessages } from "../messages.ts"
import { LinearPlugin } from "../shared/index.ts"
import { IssuesPage } from "./pages/IssuesPage.tsx"

export default defineWebPlugin(LinearPlugin, {
  pages: [{ path: "/", component: IssuesPage, title: LinearMessages.text("list.title") }],
  navigation: [
    {
      label: LinearMessages.text("nav.issues"),
      icon: ListTodo,
      category: "work",
      order: 15,
      path: "/",
    },
  ],
})
