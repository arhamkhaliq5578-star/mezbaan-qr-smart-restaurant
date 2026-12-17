import { getRepo } from "@/lib/data";
import { handle, json } from "@/lib/server/http";

export const GET = handle(async () => json(await getRepo().getMenu()));
