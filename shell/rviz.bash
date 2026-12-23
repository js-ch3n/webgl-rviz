# Source from an interactive Bash shell to override only the bare rviz command.
# Do not install a binary named rviz or change ROS package lookup globally.
_WEBGL_RVIZ_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)" || return 1
unalias rviz rviz-native 2>/dev/null || :
function rviz {
    "$_WEBGL_RVIZ_DIR/webgl-rviz" "$@"
}
function rviz-native {
    command rviz "$@"
}
