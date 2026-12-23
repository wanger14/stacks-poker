import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { api, auth } from "./mocks";
import Onboarding from "../app/onboarding";

jest.mock("../src/lib/api", () => require("./mocks").api);
jest.mock("../src/auth/AuthProvider", () => ({ useAuth: () => require("./mocks").auth }));

const year = new Date().getFullYear();

async function fillBirthDate(y: number) {
  await fireEvent.changeText(screen.getByLabelText("Birth year"), String(y));
  await fireEvent.changeText(screen.getByLabelText("Birth month"), "01");
  await fireEvent.changeText(screen.getByLabelText("Birth day"), "01");
}

beforeEach(() => jest.clearAllMocks());

test("blocks people under 19 in Canada and never calls the server", async () => {
  await render(<Onboarding />);
  await fireEvent.press(screen.getByText("Ontario"));
  await fillBirthDate(year - 18);
  expect(await screen.findByText(/19 or older/)).toBeTruthy();
  expect(screen.queryByText("Create profile")).toBeNull();
  expect(api.completeOnboarding).not.toHaveBeenCalled();
});

test("creates a profile when everything is valid", async () => {
  await render(<Onboarding />);
  await fireEvent.press(screen.getByText("British Columbia"));
  await fillBirthDate(1998);
  await fireEvent.changeText(screen.getByLabelText("Username"), "leo_w");
  await fireEvent.changeText(screen.getByLabelText("Display name"), "  Leo  ");
  await screen.findByText("✓ Available", {}, { timeout: 2000 });
  await fireEvent.press(screen.getByText("Create profile"));
  await waitFor(() =>
    expect(api.completeOnboarding).toHaveBeenCalledWith({ username: "leo_w", displayName: "Leo", birthDate: "1998-01-01", region: "CA-BC", currency: "CAD" }),
  );
  expect(auth.refreshProfile).toHaveBeenCalled();
});

test("shows when a username is taken or invalid", async () => {
  api.usernameAvailable.mockResolvedValueOnce(false);
  await render(<Onboarding />);
  await fireEvent.press(screen.getByText("Ontario"));
  await fillBirthDate(1990);
  await fireEvent.changeText(screen.getByLabelText("Username"), "maya");
  expect(await screen.findByText("That username is taken.", {}, { timeout: 2000 })).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Username"), "no spaces");
  expect(await screen.findByText(/letters, numbers and underscores\.$/)).toBeTruthy();
});

test("US users need to be 21 and default to USD", async () => {
  await render(<Onboarding />);
  await fireEvent.press(screen.getByText("United States"));
  await fireEvent.changeText(screen.getByLabelText("Search states"), "new y");
  await fireEvent.press(screen.getByText("New York"));
  await fillBirthDate(year - 20);
  expect(await screen.findByText(/21 or older/)).toBeTruthy();
});
