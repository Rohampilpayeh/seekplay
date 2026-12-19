import { defaultSettings } from "./defaults";
import type {
  AppSettings,
  AppSnapshot,
  ChatMessage,
  Invite,
  Room,
  RoomConfig,
  UpdateInfo,
} from "@/types";

const now = Date.now();
const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString();

function seed(): AppSnapshot {
  const settings = defaultSettings();
  settings.username = "Alex";
  // `?onboard=1` lets the dev preview exercise the onboarding flow from scratch.
  settings.onboarded = !(
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("onboard")
  );
  settings.avatar.value = "";
  const hostRoom: Room = {
    id: "room_demo_cinema",
    code: "K4M2-QP",
    name: "Friday Night Cinema",
    description: "One film, no distractions. Starting at nine.",
    hostId: "peer_ava",
    hostName: "Ava",
    createdAt: iso(-1000 * 60 * 42),
    maxParticipants: 6,
    locked: true,
    discoverable: true,
    playbackMode: "sync_local",
    permissions: {
      guestsControlPlayback: false,
      guestsCanChat: true,
      guestsCanShareImages: true,
      guestsCanShareFiles: true,
      maxFileMb: 512,
    },
    participants: [
      {
        peerId: "peer_ava",
        username: "Ava",
        avatarColor: "#5B91A3",
        role: "host",
        online: true,
        ready: true,
        transport: "tcp",
        rttMs: 4,
        quality: "excellent",
        positionMs: 0,
        buffering: false,
        joinedAt: iso(-1000 * 60 * 42),
        driftMs: null,
      },
      {
        peerId: "peer_marcus",
        username: "Marcus",
        avatarColor: "#5B9DFF",
        role: "guest",
        online: true,
        ready: true,
        transport: "tcp",
        rttMs: 11,
        quality: "excellent",
        positionMs: 0,
        buffering: false,
        joinedAt: iso(-1000 * 60 * 31),
        driftMs: 42,
      },
      {
        peerId: "peer_lena",
        username: "Lena",
        avatarColor: "#36C98F",
        role: "guest",
        online: true,
        ready: false,
        transport: "tcp",
        rttMs: 38,
        quality: "good",
        positionMs: 0,
        buffering: false,
        joinedAt: iso(-1000 * 60 * 12),
        driftMs: 128,
      },
    ],
    media: {
      mediaId: null,
      title: "The Quiet Signal",
      fileName: "The.Quiet.Signal.2021.1080p.mkv",
      sizeBytes: 2_147_483_648,
      durationSec: 6420,
      posterUrl: null,
      localPath: "C:\\Movies\\The.Quiet.Signal.2021.1080p.mkv",
    },
    playback: {
      playing: false,
      positionMs: 0,
      rate: 1,
      seq: 4,
      updatedAt: iso(-1000 * 45),
      controlPeerId: "peer_ava",
    },
    queue: [],
    invite: null,
    connected: true,
    relayed: false,
  };
  const second: Room = {
    ...hostRoom,
    id: "room_demo_scifi",
    code: "Z8T1-VN",
    name: "Sci-Fi Marathon",
    description: "Double feature. Bring snacks.",
    hostId: "peer_marcus",
    hostName: "Marcus",
    createdAt: iso(-1000 * 60 * 60 * 26),
    media: null,
    participants: [hostRoom.participants[1]!],
    connected: false,
  };
  return {
    version: "1.1.1",
    identity: { peerId: "peer_you", publicKey: "", createdAt: iso(-1000 * 60 * 60 * 24 * 30) },
    friendLink: "https://seekplay.nxxgfwcycvvioyn07.workers.dev/connect?peer=peer_you",
    settings,
    network: {
      discoveryEnabled: true,
      lanActive: true,
      onlinePeers: 2,
      preferredTransport: "tcp",
      transport: "tcp",
      quality: "excellent",
      localAddresses: ["192.168.1.42"],
      listenPort: 47830,
      heartbeatMs: 2000,
      reconnects: 0,
      relayConfigured: true,
      relayActive: true,
      lastError: null,
      startedAt: iso(-1000 * 60 * 38),
    },
    peers: [
      {
        id: "peer_ava",
        username: "Ava",
        deviceName: "Ava-Desktop",
        address: "192.168.1.18",
        port: 47830,
        online: true,
        source: "lan",
        transport: "tcp",
        rttMs: 4,
        jitterMs: 0.8,
        lossPercent: 0,
        quality: "excellent",
        lastSeen: iso(-2000),
        roomCode: "K4M2-QP",
        avatarColor: "#5B91A3",
        friend: true,
        blocked: false,
      },
      {
        id: "peer_marcus",
        username: "Marcus",
        deviceName: "Studio-PC",
        address: "192.168.1.27",
        port: 47830,
        online: true,
        source: "lan",
        transport: "tcp",
        rttMs: 11,
        jitterMs: 2.4,
        lossPercent: 0.2,
        quality: "excellent",
        lastSeen: iso(-4000),
        roomCode: null,
        avatarColor: "#5B9DFF",
        friend: true,
        blocked: false,
      },
      {
        id: "peer_lena",
        username: "Lena",
        deviceName: "Lena-Laptop",
        address: "192.168.1.33",
        port: 47831,
        online: false,
        source: "lan",
        transport: "tcp",
        rttMs: 38,
        jitterMs: 6.1,
        lossPercent: 0.8,
        quality: "good",
        lastSeen: iso(-1000 * 60 * 9),
        roomCode: null,
        avatarColor: "#36C98F",
        friend: false,
        blocked: false,
      },
    ],
    friends: [
      {
        peerId: "peer_ava",
        username: "Ava",
        deviceName: "Ava-Desktop",
        avatarColor: "#5B91A3",
        addedAt: iso(-1000 * 60 * 60 * 24 * 60),
        lastSeen: iso(-2000),
        favorite: true,
        blocked: false,
      },
      {
        peerId: "peer_marcus",
        username: "Marcus",
        deviceName: "Studio-PC",
        avatarColor: "#5B9DFF",
        addedAt: iso(-1000 * 60 * 60 * 24 * 22),
        lastSeen: iso(-4000),
        favorite: false,
        blocked: false,
      },
    ],
    rooms: [hostRoom, second],
    library: [
      {
        id: "media_1",
        path: "C:\\Movies\\The.Quiet.Signal.2021.1080p.mkv",
        title: "The Quiet Signal",
        folder: "C:\\Movies",
        sizeBytes: 2_147_483_648,
        addedAt: iso(-1000 * 60 * 60 * 24 * 12),
        durationSec: 6420,
        width: 1920,
        height: 1080,
        format: "MKV",
        favorite: true,
        artworkPath: null,
        lastPlayedAt: iso(-1000 * 60 * 45),
        progressSec: 1850,
        finished: false,
        subtitles: ["The.Quiet.Signal.2021.1080p.en.srt"],
        missing: false,
      },
      {
        id: "media_2",
        path: "C:\\Movies\\Metropolis.1927.1080p.mp4",
        title: "Metropolis",
        folder: "C:\\Movies",
        sizeBytes: 1_610_612_736,
        addedAt: iso(-1000 * 60 * 60 * 24 * 20),
        durationSec: 9180,
        width: 1440,
        height: 1080,
        format: "MP4",
        favorite: false,
        artworkPath: null,
        lastPlayedAt: iso(-1000 * 60 * 60 * 24 * 3),
        progressSec: 7200,
        finished: false,
        subtitles: [],
        missing: false,
      },
      {
        id: "media_3",
        path: "C:\\Movies\\Nosferatu.1922.Restored.mkv",
        title: "Nosferatu",
        folder: "C:\\Movies",
        sizeBytes: 1_073_741_824,
        addedAt: iso(-1000 * 60 * 60 * 24 * 26),
        durationSec: 5640,
        width: 1920,
        height: 1080,
        format: "MKV",
        favorite: true,
        artworkPath: null,
        lastPlayedAt: null,
        progressSec: 0,
        finished: false,
        subtitles: [],
        missing: false,
      },
      {
        id: "media_4",
        path: "D:\\Archive\\His.Girl.Friday.1940.mp4",
        title: "His Girl Friday",
        folder: "D:\\Archive",
        sizeBytes: 734_003_200,
        addedAt: iso(-1000 * 60 * 60 * 24 * 40),
        durationSec: 5520,
        width: 1280,
        height: 720,
        format: "MP4",
        favorite: false,
        artworkPath: null,
        lastPlayedAt: iso(-1000 * 60 * 60 * 24 * 8),
        progressSec: 5520,
        finished: true,
        subtitles: ["His.Girl.Friday.1940.en.srt"],
        missing: false,
      },
      {
        id: "media_5",
        path: "D:\\Archive\\The.General.1926.mkv",
        title: "The General",
        folder: "D:\\Archive",
        sizeBytes: 943_718_400,
        addedAt: iso(-1000 * 60 * 60 * 24 * 44),
        durationSec: 4680,
        width: 1440,
        height: 1080,
        format: "MKV",
        favorite: false,
        artworkPath: null,
        lastPlayedAt: null,
        progressSec: 0,
        finished: false,
        subtitles: [],
        missing: false,
      },
      {
        id: "media_6",
        path: "C:\\Movies\\Arrival.2016.2160p.mkv",
        title: "Arrival",
        folder: "C:\\Movies",
        sizeBytes: 6_871_947_674,
        addedAt: iso(-1000 * 60 * 60 * 24 * 5),
        durationSec: 6960,
        width: 3840,
        height: 2160,
        format: "MKV",
        favorite: true,
        artworkPath: null,
        lastPlayedAt: iso(-1000 * 60 * 60 * 24 * 2),
        progressSec: 0,
        finished: false,
        subtitles: [],
        missing: false,
      },
    ],
    transfers: [
      {
        id: "tr_1",
        direction: "outgoing",
        peerId: "peer_ava",
        peerName: "Ava",
        fileName: "Nosferatu.1922.Restored.mkv",
        sizeBytes: 1_073_741_824,
        transferredBytes: 1_073_741_824,
        speedBps: 0,
        state: "completed",
        hash: "sha256:8f2c…91ad",
        verified: true,
        destination: null,
        error: null,
        createdAt: iso(-1000 * 60 * 60 * 3),
        updatedAt: iso(-1000 * 60 * 60 * 2.4),
        kind: "media",
      },
      {
        id: "tr_2",
        direction: "incoming",
        peerId: "peer_marcus",
        peerName: "Marcus",
        fileName: "location-scout-notes.zip",
        sizeBytes: 48_234_496,
        transferredBytes: 24_117_248,
        speedBps: 3_450_000,
        state: "active",
        hash: "sha256:2b71…c40e",
        verified: false,
        destination: "C:\\Users\\Admin\\Downloads",
        error: null,
        createdAt: iso(-1000 * 60 * 8),
        updatedAt: iso(-1000),
        kind: "file",
      },
      {
        id: "tr_3",
        direction: "incoming",
        peerId: "peer_lena",
        peerName: "Lena",
        fileName: "screening-poster.png",
        sizeBytes: 4_812_800,
        transferredBytes: 0,
        speedBps: 0,
        state: "awaiting_approval",
        hash: null,
        verified: false,
        destination: null,
        error: null,
        createdAt: iso(-1000 * 60 * 2),
        updatedAt: iso(-1000 * 60 * 2),
        kind: "image",
      },
    ],
    activity: [
      {
        id: "a1",
        kind: "room",
        text: "Joined Friday Night Cinema",
        detail: "Hosted by Ava",
        peerName: "Ava",
        at: iso(-1000 * 60 * 42),
      },
      {
        id: "a2",
        kind: "network",
        text: "Connected to Marcus",
        detail: "TCP · 11 ms",
        peerName: "Marcus",
        at: iso(-1000 * 60 * 55),
      },
      {
        id: "a3",
        kind: "transfer",
        text: "Finished sending Nosferatu",
        detail: "1.0 GB verified",
        peerName: "Ava",
        at: iso(-1000 * 60 * 144),
      },
      {
        id: "a4",
        kind: "friend",
        text: "Added Marcus as a friend",
        detail: null,
        peerName: "Marcus",
        at: iso(-1000 * 60 * 60 * 22),
      },
    ],
    diagnostics: {
      uptimeSec: 2280,
      rtt: 5,
      rttMin: 3,
      rttMax: 14,
      jitter: 1.2,
      lossPercent: 0,
      upBps: 24_576,
      downBps: 18_432,
      transport: "tcp",
      connectionType: "Wi-Fi · 5 GHz",
      reconnects: 0,
      logs: [
        { at: iso(-1000 * 60 * 38), level: "info", message: "mDNS browse started on 192.168.1.42" },
        { at: iso(-1000 * 60 * 37), level: "info", message: "TCP listener bound to port 47830" },
        {
          at: iso(-1000 * 60 * 36),
          level: "info",
          message: "Peer Ava verified via Ed25519 handshake",
        },
      ],
    },
    activeRoomId: "room_demo_cinema",
    pendingInvites: [
      {
        id: "fr_1",
        peerId: "peer_lena",
        username: "Lena",
        deviceName: "Lena-Laptop",
        avatarColor: "#36C98F",
        at: iso(-1000 * 60 * 14),
      },
    ],
    outgoingFriendRequests: [],
    joinRequests: [],
  };
}

export function createPreviewApi() {
  const snapshot = seed();
  const messages = new Map<string, ChatMessage[]>();
  let messageSeq = 100;
  const listeners = new Set<(value: AppSnapshot) => void>();
  const messageListeners = new Set<(event: { roomId: string; messages: ChatMessage[] }) => void>();

  messages.set("room_demo_cinema", [
    {
      id: "m1",
      roomId: "room_demo_cinema",
      senderId: "peer_ava",
      senderName: "Ava",
      senderColor: "#5B91A3",
      seq: 1,
      kind: "system",
      text: "Ava started the room. Playback stays in sync automatically.",
      attachments: [],
      reactions: [],
      replyToId: null,
      createdAt: iso(-1000 * 60 * 42),
      editedAt: null,
      deleted: false,
      pending: false,
    },
    {
      id: "m2",
      roomId: "room_demo_cinema",
      senderId: "peer_ava",
      senderName: "Ava",
      senderColor: "#5B91A3",
      seq: 2,
      kind: "text",
      text: "Found a clean 1080p copy. Everyone should have it before we start.",
      attachments: [],
      reactions: [{ emoji: "👍", peerIds: ["peer_marcus", "peer_you"] }],
      replyToId: null,
      createdAt: iso(-1000 * 60 * 40),
      editedAt: null,
      deleted: false,
      pending: false,
    },
    {
      id: "m3",
      roomId: "room_demo_cinema",
      senderId: "peer_marcus",
      senderName: "Marcus",
      senderColor: "#5B9DFF",
      seq: 3,
      kind: "text",
      text: "Downloaded it earlier. Ready when you are.",
      attachments: [],
      reactions: [],
      replyToId: "m2",
      createdAt: iso(-1000 * 60 * 38),
      editedAt: null,
      deleted: false,
      pending: false,
    },
    {
      id: "m4",
      roomId: "room_demo_cinema",
      senderId: "peer_you",
      senderName: "Alex",
      senderColor: "#5B91A3",
      seq: 4,
      kind: "text",
      text: "Same here. Give me two minutes.",
      attachments: [],
      reactions: [{ emoji: "🎬", peerIds: ["peer_ava"] }],
      replyToId: null,
      createdAt: iso(-1000 * 60 * 35),
      editedAt: null,
      deleted: false,
      pending: false,
    },
  ]);

  const emit = () => {
    const copy = structuredClone(snapshot);
    listeners.forEach((listener) => listener(copy));
  };

  const snapshotOf = () => structuredClone(snapshot);

  const withRoom = (roomId: string, mutate: (room: Room) => void) => {
    const room = snapshot.rooms.find((item) => item.id === roomId);
    if (room) mutate(room);
  };

  const pushMessage = (message: ChatMessage) => {
    const list = messages.get(message.roomId) ?? [];
    list.push(message);
    messages.set(message.roomId, list);
  };

  const emitMessages = (roomId: string) => {
    const payload = { roomId, messages: structuredClone(messages.get(roomId) ?? []) };
    messageListeners.forEach((listener) => listener(payload));
  };

  const makeReply = async (): Promise<AppSnapshot> => {
    emit();
    return snapshotOf();
  };

  return {
    subscribe(handler: (value: AppSnapshot) => void) {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    subscribeMessages(handler: (event: { roomId: string; messages: ChatMessage[] }) => void) {
      messageListeners.add(handler);
      return () => messageListeners.delete(handler);
    },
    snapshot: async () => snapshotOf(),
    saveSettings: async (settings: AppSettings) => {
      snapshot.settings = settings;
      return makeReply();
    },
    completeOnboarding: async (settings: AppSettings) => {
      snapshot.settings = { ...settings, onboarded: true };
      return makeReply();
    },
    setNetworkEnabled: async (enabled: boolean) => {
      snapshot.network.discoveryEnabled = enabled;
      snapshot.network.lanActive = enabled;
      return makeReply();
    },
    restartNetwork: async () => makeReply(),
    refreshPeers: async () => makeReply(),
    addManualPeer: async () => makeReply(),
    removeManualPeer: async () => makeReply(),
    connectPeer: async () => makeReply(),
    disconnectPeer: async () => makeReply(),
    addFriend: async (peerId: string) => {
      const peer = snapshot.peers.find((item) => item.id === peerId);
      if (peer && !snapshot.friends.some((friend) => friend.peerId === peerId)) {
        peer.friend = true;
        snapshot.friends.push({
          peerId,
          username: peer.username,
          deviceName: peer.deviceName,
          avatarColor: peer.avatarColor,
          addedAt: new Date().toISOString(),
          lastSeen: peer.lastSeen,
          favorite: false,
          blocked: false,
        });
      }
      return makeReply();
    },
    addFriendById: async (input: string) => {
      const match = input.toLowerCase().match(/peer_[a-z0-9]{8,64}/);
      const term = match ? match[0] : input.trim().toLowerCase();
      const peer = snapshot.peers.find(
        (item) =>
          item.id.toLowerCase() === term ||
          item.username.toLowerCase() === term ||
          item.deviceName.toLowerCase() === term,
      );
      if (peer && !snapshot.friends.some((friend) => friend.peerId === peer.id)) {
        peer.friend = true;
        snapshot.friends.push({
          peerId: peer.id,
          username: peer.username,
          deviceName: peer.deviceName,
          avatarColor: peer.avatarColor,
          addedAt: new Date().toISOString(),
          lastSeen: peer.lastSeen,
          favorite: false,
          blocked: false,
        });
      }
      return makeReply();
    },
    cancelFriendRequest: async (peerId: string) => {
      snapshot.outgoingFriendRequests = snapshot.outgoingFriendRequests.filter(
        (request) => request.peerId !== peerId,
      );
      snapshot.peers = snapshot.peers.map((peer) =>
        peer.id === peerId ? { ...peer, requestPending: false } : peer,
      );
      return makeReply();
    },
    removeFriend: async (peerId: string) => {
      snapshot.friends = snapshot.friends.filter((friend) => friend.peerId !== peerId);
      snapshot.peers = snapshot.peers.map((peer) =>
        peer.id === peerId ? { ...peer, friend: false } : peer,
      );
      return makeReply();
    },
    toggleFavoriteFriend: async (peerId: string) => {
      snapshot.friends = snapshot.friends.map((friend) =>
        friend.peerId === peerId ? { ...friend, favorite: !friend.favorite } : friend,
      );
      return makeReply();
    },
    blockPeer: async (peerId: string, blocked: boolean) => {
      snapshot.friends = snapshot.friends.map((friend) =>
        friend.peerId === peerId ? { ...friend, blocked } : friend,
      );
      return makeReply();
    },
    respondFriendRequest: async (requestId: string) => {
      snapshot.pendingInvites = snapshot.pendingInvites.filter(
        (request) => request.id !== requestId,
      );
      return makeReply();
    },
    inviteFriendToRoom: async () => undefined,
    createRoom: async (config: RoomConfig) => {
      const room: Room = {
        id: `room_${Date.now()}`,
        code: "P7QX-42",
        name: config.name,
        description: config.description,
        hostId: snapshot.identity.peerId,
        hostName: snapshot.settings.username,
        createdAt: new Date().toISOString(),
        maxParticipants: config.maxParticipants,
        locked: Boolean(config.password),
        discoverable: config.discoverable,
        playbackMode: config.playbackMode,
        permissions: config.permissions,
        participants: [
          {
            peerId: snapshot.identity.peerId,
            username: snapshot.settings.username,
            avatarColor: snapshot.settings.avatar.color,
            role: "host",
            online: true,
            ready: true,
            transport: "tcp",
            rttMs: 0,
            quality: "excellent",
            positionMs: 0,
            buffering: false,
            joinedAt: new Date().toISOString(),
            driftMs: null,
          },
        ],
        media: null,
        playback: {
          playing: false,
          positionMs: 0,
          rate: 1,
          seq: 1,
          updatedAt: new Date().toISOString(),
          controlPeerId: snapshot.identity.peerId,
        },
        queue: [],
        invite: null,
        connected: true,
        relayed: false,
      };
      const invite: Invite = {
        roomId: room.id,
        code: room.code,
        token: "preview-token",
        link: `seekplay://join/${room.code}?t=preview-token`,
        hostAddress: "192.168.1.42",
        hostPort: 47830,
        createdAt: new Date().toISOString(),
      };
      room.invite = invite;
      snapshot.rooms = [room, ...snapshot.rooms];
      snapshot.activeRoomId = room.id;
      emit();
      return { room, invite };
    },
    joinRoom: async () => {
      const room = snapshot.rooms[0];
      if (!room) throw new Error("Room not found on this network");
      snapshot.activeRoomId = room.id;
      room.connected = true;
      emit();
      return { room, needsApproval: false };
    },
    leaveRoom: async (roomId: string) => {
      snapshot.rooms = snapshot.rooms.filter((room) => room.id !== roomId);
      if (snapshot.activeRoomId === roomId) snapshot.activeRoomId = null;
      return makeReply();
    },
    closeRoom: async (roomId: string) => {
      snapshot.rooms = snapshot.rooms.filter((room) => room.id !== roomId);
      if (snapshot.activeRoomId === roomId) snapshot.activeRoomId = null;
      return makeReply();
    },
    respondJoinRequest: async () => makeReply(),
    setReady: async (roomId: string, ready: boolean) => {
      withRoom(roomId, (room) => {
        room.participants = room.participants.map((participant) =>
          participant.peerId === snapshot.identity.peerId ? { ...participant, ready } : participant,
        );
      });
      return makeReply();
    },
    setRoomMedia: async (roomId: string, path: string) => {
      const item = snapshot.library.find((entry) => entry.path === path);
      withRoom(roomId, (room) => {
        room.media = {
          mediaId: item?.id ?? null,
          title: item?.title ?? path.split(/[\\/]/).pop() ?? "Movie",
          fileName: path.split(/[\\/]/).pop() ?? "",
          sizeBytes: item?.sizeBytes ?? 0,
          durationSec: item?.durationSec ?? null,
          posterUrl: null,
          localPath: path,
        };
      });
      return makeReply();
    },
    playback_command: async () => makeReply(),
    playbackCommand: async () => makeReply(),
    reportPlaybackPosition: async () => undefined,
    addToQueue: async (roomId: string, path: string) => {
      const item = snapshot.library.find((entry) => entry.path === path);
      withRoom(roomId, (room) => {
        room.queue.push({
          id: `q_${Date.now()}`,
          mediaId: item?.id ?? null,
          title: item?.title ?? "Untitled",
          fileName: path.split(/[\\/]/).pop() ?? "",
          addedBy: snapshot.settings.username,
          addedAt: new Date().toISOString(),
          sizeBytes: item?.sizeBytes ?? 0,
        });
      });
      return makeReply();
    },
    removeFromQueue: async (roomId: string, itemId: string) => {
      withRoom(roomId, (room) => {
        room.queue = room.queue.filter((item) => item.id !== itemId);
      });
      return makeReply();
    },
    playQueueItem: async (roomId: string, itemId: string) => {
      const room = snapshot.rooms.find((entry) => entry.id === roomId);
      const queued = room?.queue.find((item) => item.id === itemId);
      if (room && queued) {
        room.media = {
          mediaId: queued.mediaId,
          title: queued.title,
          fileName: queued.fileName,
          sizeBytes: queued.sizeBytes,
          durationSec: null,
          posterUrl: null,
          localPath: null,
        };
        room.queue = room.queue.filter((item) => item.id !== itemId);
      }
      return makeReply();
    },
    updateRoom: async (roomId: string, config: RoomConfig) => {
      withRoom(roomId, (room) => {
        room.name = config.name;
        room.description = config.description;
        room.maxParticipants = config.maxParticipants;
        room.discoverable = config.discoverable;
        room.permissions = config.permissions;
      });
      return makeReply();
    },
    getSubtitles: async () => "",
    getSubtitleData: async () => new ArrayBuffer(0),
    getSubtitleTracks: async () => [],
    saveScreenshot: async () => "",
    saveVideoScreenshot: async () => "",
    sendChat: async (
      roomId: string,
      draft: {
        text: string;
        replyToId: string | null;
        attachments: { name: string; mime: string; path: string }[];
      },
    ) => {
      const message: ChatMessage = {
        id: `m_${Date.now()}`,
        roomId,
        senderId: snapshot.identity.peerId,
        senderName: snapshot.settings.username,
        senderColor: snapshot.settings.avatar.color,
        seq: ++messageSeq,
        kind: "text",
        text: draft.text,
        attachments: draft.attachments.map((attachment, index) => ({
          id: `att_${Date.now()}_${index}`,
          name: attachment.name,
          mime: attachment.mime,
          sizeBytes: 0,
          kind: attachment.mime.startsWith("image/") ? "image" : "file",
          width: null,
          height: null,
          transferId: null,
          localPath: attachment.path,
          dataUrl: null,
          hash: null,
          state: "ready",
          progress: 100,
        })),
        reactions: [],
        replyToId: draft.replyToId,
        createdAt: new Date().toISOString(),
        editedAt: null,
        deleted: false,
        pending: false,
      };
      pushMessage(message);
      emit();
      emitMessages(roomId);
      return snapshotOf();
    },
    get_room_messages: async (roomId: string) => structuredClone(messages.get(roomId) ?? []),
    getMessages: async (roomId: string) => structuredClone(messages.get(roomId) ?? []),
    setTyping: async () => undefined,
    editMessage: async (roomId: string, messageId: string, text: string) => {
      const list = messages.get(roomId) ?? [];
      messages.set(
        roomId,
        list.map((message) =>
          message.id === messageId
            ? { ...message, text, editedAt: new Date().toISOString() }
            : message,
        ),
      );
      emitMessages(roomId);
      return makeReply();
    },
    deleteMessage: async (roomId: string, messageId: string) => {
      const list = messages.get(roomId) ?? [];
      messages.set(
        roomId,
        list.map((message) =>
          message.id === messageId ? { ...message, deleted: true, text: "" } : message,
        ),
      );
      emitMessages(roomId);
      return makeReply();
    },
    toggleReaction: async (roomId: string, messageId: string, emoji: string) => {
      const list = messages.get(roomId) ?? [];
      messages.set(
        roomId,
        list.map((message) => {
          if (message.id !== messageId) return message;
          const existing = message.reactions.find((reaction) => reaction.emoji === emoji);
          if (!existing)
            return {
              ...message,
              reactions: [...message.reactions, { emoji, peerIds: [snapshot.identity.peerId] }],
            };
          const peerIds = existing.peerIds.includes(snapshot.identity.peerId)
            ? existing.peerIds.filter((id) => id !== snapshot.identity.peerId)
            : [...existing.peerIds, snapshot.identity.peerId];
          return {
            ...message,
            reactions: message.reactions
              .map((reaction) => (reaction.emoji === emoji ? { ...reaction, peerIds } : reaction))
              .filter((reaction) => reaction.peerIds.length > 0),
          };
        }),
      );
      emitMessages(roomId);
      return makeReply();
    },
    addMediaFolder: async () => makeReply(),
    removeMediaFolder: async () => makeReply(),
    scanLibrary: async () => makeReply(),
    toggleFavoriteMedia: async (mediaId: string) => {
      snapshot.library = snapshot.library.map((item) =>
        item.id === mediaId ? { ...item, favorite: !item.favorite } : item,
      );
      return makeReply();
    },
    setMediaArtwork: async () => makeReply(),
    updateMediaProgress: async (mediaId: string, progressSec: number, finished: boolean) => {
      snapshot.library = snapshot.library.map((item) =>
        item.id === mediaId
          ? { ...item, progressSec, finished, lastPlayedAt: new Date().toISOString() }
          : item,
      );
      return makeReply();
    },
    forgetMedia: async (mediaId: string) => {
      snapshot.library = snapshot.library.filter((item) => item.id !== mediaId);
      return makeReply();
    },
    localUrl: async () => "",
    importAvatar: async () => "",
    respondTransfer: async (transferId: string, accept: boolean) => {
      snapshot.transfers = snapshot.transfers.map((transfer) =>
        transfer.id === transferId
          ? { ...transfer, state: accept ? "active" : "cancelled" }
          : transfer,
      );
      return makeReply();
    },
    pauseTransfer: async (transferId: string) => {
      snapshot.transfers = snapshot.transfers.map((transfer) =>
        transfer.id === transferId ? { ...transfer, state: "paused" } : transfer,
      );
      return makeReply();
    },
    resumeTransfer: async (transferId: string) => {
      snapshot.transfers = snapshot.transfers.map((transfer) =>
        transfer.id === transferId ? { ...transfer, state: "active" } : transfer,
      );
      return makeReply();
    },
    cancelTransfer: async (transferId: string) => {
      snapshot.transfers = snapshot.transfers.map((transfer) =>
        transfer.id === transferId ? { ...transfer, state: "cancelled" } : transfer,
      );
      return makeReply();
    },
    retryTransfer: async (transferId: string) => {
      snapshot.transfers = snapshot.transfers.map((transfer) =>
        transfer.id === transferId ? { ...transfer, state: "active" } : transfer,
      );
      return makeReply();
    },
    openPath: async () => undefined,
    downloadStream: async () => {
      throw new Error("Downloads need the desktop app");
    },
    roomStreamUrl: async () => {
      throw new Error("Remote room streaming needs the desktop app");
    },
    cancelDownload: async () => undefined,
    openUrl: async () => undefined,
    revealPath: async () => undefined,
    player_command: async () => ({ active: false, engine: "builtin", positionSec: null }),
    playerCommand: async () => ({ active: false, engine: "builtin", positionSec: null }),
    player: async () => ({ active: false, engine: "builtin", positionSec: null }),
    detectPlayers: async () => [],
    startExternalPlayer: async () => ({
      active: false,
      engine: "builtin",
      positionSec: null,
      durationSec: null,
      paused: null,
      path: null,
    }),
    externalPlayerCommand: async () => ({
      active: false,
      engine: "builtin",
      positionSec: null,
      durationSec: null,
      paused: null,
      path: null,
    }),
    externalPlayerStatus: async () => ({
      active: false,
      engine: "builtin",
      positionSec: null,
      durationSec: null,
      paused: null,
      path: null,
    }),
    stopExternalPlayer: async () => undefined,
    savePastedImage: async () => "",
    checkUpdate: async (): Promise<UpdateInfo> => ({
      available: false,
      version: null,
      notes: null,
      date: null,
      downloading: false,
      progress: 0,
      ready: false,
      error: null,
    }),
    downloadUpdate: async (): Promise<UpdateInfo> => ({
      available: true,
      version: "0.1.1",
      notes: null,
      date: null,
      downloading: false,
      progress: 100,
      ready: true,
      error: null,
    }),
    installUpdate: async () => undefined,
    diagnosticsReport: async () => "SeekPlay preview mode — diagnostics unavailable.",
    clearHistory: async () => {
      snapshot.activity = [];
      snapshot.library = snapshot.library.map((item) => ({
        ...item,
        progressSec: 0,
        finished: false,
        lastPlayedAt: null,
      }));
      snapshot.rooms = snapshot.rooms.filter((room) => room.connected);
      return makeReply();
    },
    resetLocalData: async () => {
      snapshot.friends = [];
      snapshot.rooms = [];
      snapshot.library = [];
      snapshot.activity = [];
      snapshot.transfers = [];
      snapshot.pendingInvites = [];
      snapshot.joinRequests = [];
      snapshot.activeRoomId = null;
      snapshot.settings = {
        ...snapshot.settings,
        username: "",
        onboarded: false,
        account: { createdAt: null, pinHash: null, pinSalt: null },
        mediaFolders: [],
      };
      return makeReply();
    },
  };
}
