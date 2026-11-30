"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { UserPlusIcon, UsersIcon, XIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { describeError } from "@/shared/api/gateway";
import { useAddMember, useMembers, useRemoveMember, useSession } from "@/shared/auth/api";
import type { Project } from "@/shared/projects/api";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { NativeSelect, NativeSelectOption } from "@/shared/ui/native-select";
import { Skeleton } from "@/shared/ui/skeleton";

const schema = z.object({
  email: z.string().trim().max(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter their email address."),
  role: z.enum(["member", "owner"]),
});

type Values = z.infer<typeof schema>;

/**
 * Who may see the project (NFR5): its owners and members. Owners (and the administrator) add people who have an
 * account, by email, and remove them; a project keeps at least one owner.
 */
export function MembersDialog({ project, open, onOpenChange }: { project: Project; open: boolean; onOpenChange: (open: boolean) => void }) {
  const session = useSession();
  const members = useMembers(project.id, open);
  const add = useAddMember(project.id);
  const remove = useRemoveMember(project.id);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: "", role: "member" } });
  const { errors, isSubmitting } = form.formState;
  const me = session.data;
  const owner = !!me && (me.is_admin || members.data?.some((member) => member.user_id === me.id && member.role === "owner"));

  async function submit(values: Values) {
    try {
      await add.mutateAsync(values);
      form.reset({ email: "", role: values.role });
      toast.success(`${values.email} can now see ${project.name}`);
    } catch {
      // shown below
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UsersIcon aria-hidden className="size-5" /> Members of {project.name}
          </DialogTitle>
          <DialogDescription>Only the people listed here see this project and its data.</DialogDescription>
        </DialogHeader>
        {members.isPending ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : members.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{describeError(members.error)}</AlertDescription>
          </Alert>
        ) : (
          <ul className="divide-y rounded-xl border" aria-label="Members">
            {members.data.length === 0 ? (
              <li className="p-3 text-sm text-muted-foreground">Nobody yet: only the administrator sees it.</li>
            ) : null}
            {members.data.map((member) => (
              <li key={member.user_id} className="flex items-center gap-3 p-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{member.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{member.email}</span>
                </span>
                <Badge variant={member.role === "owner" ? "default" : "outline"}>{member.role === "owner" ? "Owner" : "Member"}</Badge>
                {owner ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove ${member.name}`}
                    disabled={remove.isPending}
                    onClick={() =>
                      remove.mutate(member.user_id, { onError: (error) => toast.error("Not removed", { description: describeError(error) }) })
                    }
                  >
                    <XIcon aria-hidden />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {owner ? (
          <form noValidate onSubmit={form.handleSubmit(submit)} className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <Field data-invalid={!!errors.email} className="min-w-0 flex-1">
                <FieldLabel htmlFor="member-email">Add someone by email</FieldLabel>
                <Input id="member-email" type="email" aria-invalid={!!errors.email} {...form.register("email")} />
                <FieldError errors={[errors.email]} />
              </Field>
              <Field className="sm:w-32">
                <FieldLabel htmlFor="member-role">As</FieldLabel>
                <NativeSelect id="member-role" className="w-full" {...form.register("role")}>
                  <NativeSelectOption value="member">Member</NativeSelectOption>
                  <NativeSelectOption value="owner">Owner</NativeSelectOption>
                </NativeSelect>
              </Field>
            </div>
            {add.isError ? (
              <Alert variant="destructive">
                <AlertDescription>{describeError(add.error)}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" disabled={isSubmitting}>
              <UserPlusIcon aria-hidden /> Add
            </Button>
            <p className="text-xs text-muted-foreground">They need an account first: they create one on the sign-in screen.</p>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">Only the project&apos;s owners change who is in it.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
