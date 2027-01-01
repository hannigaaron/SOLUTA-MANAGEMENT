import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { homePath } from "@/lib/edition";

export default async function Home() {
  redirect((await getUser()) ? homePath() : "/login");
}
