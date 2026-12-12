import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const projects = defineCollection({
  loader: glob({ base: "./src/content/projects", pattern: "**/*.{md,mdx}" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    url: z.url(),
    order: z.number().default(0),
    draft: z.boolean().default(false),
    // Simulation shown in the hover card on the projects page.
    sim: z.enum(["gto", "micro", "bracket", "parser"]).optional(),
  }),
});

export const collections = { projects };
