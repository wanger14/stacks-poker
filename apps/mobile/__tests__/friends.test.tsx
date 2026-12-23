import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { api } from "./mocks";
import Friends from "../app/friends";

jest.mock("../src/lib/api", () => require("./mocks").api);
jest.mock("../src/auth/AuthProvider", () => ({ useAuth: () => ({ status: "ready" }) }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

const person = (id: string, name: string, state: string) => ({ id, username: name.toLowerCase(), display_name: name, avatar_url: null, state });

test("groups people and accepts a request", async () => {
  api.myFriends.mockResolvedValue([person("1", "Maya", "request_received"), person("2", "Leo", "friends"), person("3", "Sam", "blocked")]);
  await render(<Friends />);
  expect(await screen.findByText("Requests")).toBeTruthy();
  expect(screen.getByText("Friends")).toBeTruthy();
  expect(screen.getByText("Blocked")).toBeTruthy();
  await fireEvent.press(screen.getByText("Accept"));
  await waitFor(() => expect(api.respondFriendRequest).toHaveBeenCalledWith("1", true));
  await fireEvent.press(screen.getByText("Unblock"));
  await waitFor(() => expect(api.unblockUser).toHaveBeenCalledWith("3"));
});

test("searches and sends a request", async () => {
  api.myFriends.mockResolvedValue([]);
  api.searchProfiles.mockResolvedValue([person("9", "Priya", "none")]);
  await render(<Friends />);
  await fireEvent.changeText(screen.getByLabelText("Search people"), "pri");
  await fireEvent.press(await screen.findByText("Add", {}, { timeout: 2000 }));
  await waitFor(() => expect(api.sendFriendRequest).toHaveBeenCalledWith("priya"));
});
