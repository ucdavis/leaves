import { z } from 'zod';

const departmentSearchSchema = z.object({
  peopleFor: z
    .union([z.string(), z.number().int()])
    .transform(String)
    .pipe(z.string().trim().min(1))
    .optional(),
});

export function validateDepartmentSearch(search: Record<string, unknown>) {
  const result = departmentSearchSchema.safeParse(search);
  return result.success ? result.data : {};
}

export const departmentRouteSearchOptions = {
  validateSearch: validateDepartmentSearch,
};
