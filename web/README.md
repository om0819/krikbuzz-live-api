# Krikbuzz web client

Use the root README for setup. The normal build uses the API on the same origin and WebSocket transport. For separate frontend development use VITE_API_URL=http://localhost:4000 and set the server WEB_ORIGIN to the exact Vite origin. The optional VITE_SAMPLE=true mode uses stored fixtures for local layout work only. Do not enable it in a submission. Tests run with npm run test:web from the repository root.

Static assets include a cricket photograph from https://images.unsplash.com/photo-1531415074968-036ba1b575da and fixture-only avatars from i.pravatar.cc. Flags, Lucide and Barlow licenses are in public.
