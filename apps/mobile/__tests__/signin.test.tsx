import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { api } from "./mocks";
import SignIn from "../app/sign-in";

jest.mock("../src/lib/api", () => require("./mocks").api);
jest.mock("expo-apple-authentication", () => ({ isAvailableAsync: jest.fn().mockResolvedValue(false) }));

test("signs in with an emailed 6-digit code", async () => {
  await render(<SignIn />);
  const button = screen.getByText("Email me a code");
  await fireEvent.changeText(screen.getByLabelText("Email address"), "Leo@Example.com");
  await fireEvent.press(button);
  await waitFor(() => expect(api.sendEmailCode).toHaveBeenCalledWith("Leo@Example.com"));
  await fireEvent.changeText(await screen.findByLabelText("Sign-in code"), "12a3456");
  await fireEvent.press(screen.getByText("Sign in"));
  await waitFor(() => expect(api.verifyEmailCode).toHaveBeenCalledWith("Leo@Example.com", "123456"));
});

test("shows server errors in plain language", async () => {
  api.sendEmailCode.mockRejectedValueOnce(new Error("Can't reach the server."));
  await render(<SignIn />);
  await fireEvent.changeText(screen.getByLabelText("Email address"), "leo@example.com");
  await fireEvent.press(screen.getByText("Email me a code"));
  expect(await screen.findByText("Can't reach the server.")).toBeTruthy();
});

test("shows the not-gambling disclaimer", async () => {
  await render(<SignIn />);
  expect(screen.getByText(/doesn't facilitate gambling/)).toBeTruthy();
});
