import { Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/shell/app-shell";
import { DashboardPage } from "@/features/dashboard/dashboard";
import { DiscoverPage } from "@/features/discovery/discover";
import { LibraryPage } from "@/features/library/library";
import { RoomsPage } from "@/features/rooms/rooms";
import { RoomPage } from "@/features/rooms/room";
import { TransfersPage } from "@/features/transfers/transfers";
import { FriendsPage } from "@/features/friends/friends";
import { ActivityPage } from "@/features/activity/activity";
import { ChatPage } from "@/features/chat/chat-page";
import { DiagnosticsPage } from "@/features/diagnostics/diagnostics";
import { SettingsPage } from "@/features/settings/settings";
import { PlayerPage } from "@/features/player/player-page";
import { NotFoundPage } from "@/features/misc/not-found";

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/rooms" element={<RoomsPage />} />
        <Route path="/rooms/:roomId" element={<RoomPage />} />
        <Route path="/watch/:mediaId" element={<PlayerPage />} />
        <Route path="/transfers" element={<TransfersPage />} />
        <Route path="/friends" element={<FriendsPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/diagnostics" element={<DiagnosticsPage />} />
        <Route path="/settings/*" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
