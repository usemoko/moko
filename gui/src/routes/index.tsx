import { useQuery } from "@tanstack/react-query";
import { createRoute } from "@tanstack/react-router";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";

import reactLogo from "../assets/react.svg";
import { Route as rootRoute } from "./__root";

import "../App.css";

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: Index,
});

function Index() {
  const [name, setName] = useState("");

  const {
    data: greetMsg,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ["greet", name],
    queryFn: () => invoke<string>("greet", { name }),
    enabled: false,
  });

  return (
    <main className="container">
      <h1>Welcome to Tauri + React</h1>

      <div className="row">
        <a href="https://vite.dev" target="_blank" rel="noreferrer">
          <img src="/vite.svg" className="logo vite" alt="Vite logo" />
        </a>
        <a href="https://tauri.app" target="_blank" rel="noreferrer">
          <img src="/tauri.svg" className="logo tauri" alt="Tauri logo" />
        </a>
        <a href="https://react.dev" target="_blank" rel="noreferrer">
          <img src={reactLogo} className="logo react" alt="React logo" />
        </a>
      </div>
      <p>Click on the Tauri, Vite, and React logos to learn more.</p>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          refetch();
        }}
      >
        <input
          id="greet-input"
          onChange={(e) => setName(e.currentTarget.value)}
          placeholder="Enter a name..."
        />
        <button type="submit">{isFetching ? "..." : "Greet"}</button>
      </form>
      <p>{greetMsg}</p>
    </main>
  );
}
