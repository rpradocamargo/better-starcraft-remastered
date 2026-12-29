# For Homebrew: Casks/better-starcraft-remastered.rb in rpradocamargo/homebrew-tap. It always gets the
# latest release, and the app updates itself after that, so this file stays the same.
cask "better-starcraft-remastered" do
  version :latest
  sha256 :no_check

  url "https://github.com/rpradocamargo/better-starcraft-remastered/releases/latest/download/Better-StarCraft-Remastered.dmg"
  name "Better StarCraft Remastered"
  desc "StarCraft: Remastered with smooth motion, a ranked ladder and online matches"
  homepage "https://github.com/rpradocamargo/better-starcraft-remastered"

  depends_on arch: :arm64
  depends_on macos: :golden_gate

  app "Better StarCraft Remastered.app"

  zap trash: [
    "~/.sc-smooth-motion",
    "~/Library/Caches/io.github.rpradocamargo.better-starcraft-remastered",
    "~/Library/HTTPStorages/io.github.rpradocamargo.better-starcraft-remastered",
    "~/Library/Preferences/io.github.rpradocamargo.better-starcraft-remastered.plist",
    "~/Library/WebKit/io.github.rpradocamargo.better-starcraft-remastered",
  ]
end
