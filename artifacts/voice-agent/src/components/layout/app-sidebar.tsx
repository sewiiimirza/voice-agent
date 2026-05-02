import { Link, useLocation } from "wouter";
import { Plus, MessageSquare, Trash2, Loader2 } from "lucide-react";
import { format } from "date-fns";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuAction,
} from "@/components/ui/sidebar";
import {
  useListOpenaiConversations,
  useCreateOpenaiConversation,
  useDeleteOpenaiConversation,
  getListOpenaiConversationsQueryKey
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";

export function AppSidebar() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { data: conversations, isLoading } = useListOpenaiConversations();
  
  const createMutation = useCreateOpenaiConversation({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getListOpenaiConversationsQueryKey() });
        setLocation(`/c/${data.id}`);
      }
    }
  });

  const deleteMutation = useDeleteOpenaiConversation({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListOpenaiConversationsQueryKey() });
        setLocation(`/`);
      }
    }
  });

  const handleCreate = () => {
    createMutation.mutate({
      data: {
        title: `Conversation ${format(new Date(), "MMM d, h:mm a")}`
      }
    });
  };

  const sortedConversations = conversations?.sort((a, b) => 
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  ) || [];

  return (
    <Sidebar className="border-r border-white/8 bg-black/40 backdrop-blur-xl text-sidebar-foreground">
      <SidebarHeader className="p-4">
        <Button 
          onClick={handleCreate} 
          disabled={createMutation.isPending}
          className="w-full justify-start gap-2 bg-gradient-to-r from-primary/80 to-cyan-500/60 text-white border-0 hover:from-primary hover:to-cyan-500 shadow-lg shadow-primary/20"
          variant="outline"
        >
          {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          New Conversation
        </Button>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="text-white/30 text-[10px] tracking-[0.25em] uppercase font-medium">HISTORY</SidebarGroupLabel>
          <SidebarGroupContent>
            {isLoading ? (
              <div className="flex items-center justify-center p-4">
                <Loader2 className="h-5 w-5 animate-spin text-white/30" />
              </div>
            ) : sortedConversations.length === 0 ? (
              <div className="p-4 text-xs text-white/40 text-center font-light">
                No past conversations.
              </div>
            ) : (
              <SidebarMenu>
                {sortedConversations.map((conv) => (
                  <SidebarMenuItem key={conv.id}>
                    <SidebarMenuButton asChild>
                      <Link href={`/c/${conv.id}`} className="flex items-center gap-2 w-full pr-8 hover:bg-white/8 rounded-lg transition-all duration-200 border-l-2 border-transparent hover:border-primary/50 text-white/80 hover:text-white">
                        <MessageSquare className="h-4 w-4 shrink-0 text-white/40" />
                        <span className="truncate text-sm font-light">{conv.title}</span>
                      </Link>
                    </SidebarMenuButton>
                    <SidebarMenuAction
                      onClick={() => deleteMutation.mutate({ id: conv.id })}
                      className="text-white/40 hover:text-destructive hover:bg-white/10 transition-colors"
                    >
                      {deleteMutation.isPending && deleteMutation.variables?.id === conv.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </SidebarMenuAction>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
