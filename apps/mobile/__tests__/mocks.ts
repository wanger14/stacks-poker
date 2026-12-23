// Shared mocks: screens talk to the backend only through src/lib/api, so we mock that one module.
export const api = {
  friendlyError: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  sendEmailCode: jest.fn().mockResolvedValue(undefined),
  verifyEmailCode: jest.fn().mockResolvedValue(undefined),
  signInWithApple: jest.fn(),
  signInWithGoogle: jest.fn(),
  signOut: jest.fn().mockResolvedValue(undefined),
  usernameAvailable: jest.fn().mockResolvedValue(true),
  completeOnboarding: jest.fn().mockResolvedValue({}),
  myFriends: jest.fn().mockResolvedValue([]),
  searchProfiles: jest.fn().mockResolvedValue([]),
  sendFriendRequest: jest.fn().mockResolvedValue("request_sent"),
  respondFriendRequest: jest.fn().mockResolvedValue("friends"),
  removeFriend: jest.fn(),
  blockUser: jest.fn(),
  unblockUser: jest.fn(),
  reportUser: jest.fn(),
};
export const auth = { status: "needs_onboarding", session: null, profile: null, refreshProfile: jest.fn().mockResolvedValue(undefined) };
