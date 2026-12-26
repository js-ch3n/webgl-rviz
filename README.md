# WebGL RViz · rviz-classic

这个分支按 **ROS 1 Noetic 的 RViz 1.14.26** 还原常用界面和操作。浏览器直接用 WebGL 绘制场景，Python 节点负责 ROS 消息、TF 和配置转换。默认使用英文菜单、Displays 和 Views 停靠面板、底部 Time 面板及原生工具栏。

![RViz Classic 在浏览器中的运行截图，使用模拟 ROS 点云](docs/preview.png)

可对照[原生 RViz 截图](docs/native-rviz.png)和[网页版截图](docs/preview.png)。两端使用同一份配置、同一组 18,146 点的模拟室内点云和 1200 × 846 的窗口。截图用于对比布局、视角和颜色，帧率不代表实际建图性能。

## 在 Ubuntu 或 WSL2 上启动

已在 Ubuntu 20.04、ROS Noetic、Python 3 和 Windows Edge 下验证。终端使用 Bash。建议先安装 ROS Noetic 桌面环境。原生 RViz 已安装时，服务会从本机 ROS 包读取默认布局及图标，无需启动原生 RViz 窗口。

```bash
source /opt/ros/noetic/setup.bash
git clone -b rviz-classic https://github.com/js-ch3n/webgl-rviz.git "$HOME/workspace/webgl-rviz-classic"
cd "$HOME/workspace/webgl-rviz-classic"
./webgl-rviz
```

服务默认监听所有 IPv4 网卡（`0.0.0.0:8766`），本机浏览器打开 [127.0.0.1:8766](http://127.0.0.1:8766/)。此端口与 `main` 分支使用的 8765 端口分开。WSL 会尝试打开 Windows 默认浏览器。若未自动打开，可直接访问终端打印的地址。使用 `--port 8877` 可改端口，`--no-browser` 可禁止自动打开浏览器。

同网段设备打开服务所在机器的局域网地址，例如 `http://192.168.1.20:8766/`。用 `--bind 127.0.0.1` 可限制为本机访问，或用 `--bind 192.168.1.20` 指定单个私有 IPv4 地址。默认只有服务所在机器可以通过工具向 ROS 发布。同一可信局域网的其他设备也需要发布时，可以加 `--allow-remote-tools`，该选项会为所有能访问服务的客户端开放 ROS 工具发布。用 roslaunch 启动时可用 `bind:=127.0.0.1` 限制为本机访问，或用 `allow_remote_tools:=true` 开启远程发布。

如果还没运行 ROS Master，默认本机环境下 `roslaunch` 会启动它。按 `Ctrl+C` 停止本次启动的进程，包含本次启动的 Master。已有建图节点时，在连接相同 Master 的另一个终端启动查看器即可。需要自定义消息定义时先加载对应工作空间。

直接运行 `scripts/webgl_rviz_node.py` 时需已有 ROS Master。若连接失败，节点会打印包含 Master 地址的 `[WARN]` 提示并退出。请先启动 `roscore` 或检查 `ROS_MASTER_URI` 后重试。

精简环境需要补齐依赖。Three.js 已随仓库提供，无需 npm 或 rosbridge。

```bash
sudo apt install git python3-numpy python3-rospkg python3-yaml fonts-dejavu-core \
  ros-noetic-roslaunch ros-noetic-rospy ros-noetic-roslib ros-noetic-tf2-ros \
  ros-noetic-std-msgs ros-noetic-geometry-msgs ros-noetic-sensor-msgs \
  ros-noetic-nav-msgs ros-noetic-visualization-msgs ros-noetic-rviz
```

## 加载 3D Gaussian Splatting 模型

在 Displays 中选 **Add → Gaussian Splat**，再用 **Choose PLY…** 选择本地文件。浏览器直接读取二进制小端 3DGS PLY，支持 0 至 3 阶球谐颜色，需要 WebGL 2。模型采用文件中的 XYZ 坐标，适用于 Z-up 模型。

用 **Reference Frame**、**Position**、**Rotation (°)**（Roll、Pitch、Yaw）和 **Scale** 将模型与 ROS 场景对齐。保存配置可保留这些属性，重新打开配置后需重新选择本地 PLY。

## 让 rviz 命令打开这一版

先在当前 Bash 中试用。加载前请确保已加载 ROS Noetic 环境。

```bash
source "$HOME/workspace/webgl-rviz-classic/shell/rviz.bash"
type rviz
rviz
```

| 命令 | 行为 |
| --- | --- |
| `rviz` | 启动或打开已运行的 Classic 网页 |
| `rviz -d /path/to/config.rviz` | 启动时加载指定配置。若已有服务，请在页面使用 File → Open Config，或另选端口 |
| `rviz --port 8877 --no-browser` | 在指定端口启动且不打开浏览器 |
| `rviz-native` 或 `command rviz` | 使用原生 RViz |
| `rviz-native -d /path/to/config.rviz` | 使用原生 RViz 打开同一配置 |

要让新终端也使用该分支，把下面这行放到 `~/.bashrc` 的 ROS 和工作空间配置之后。如果已经添加过 `main` 的配置，用这一行替换原来的那行。

```bash
source "$HOME/workspace/webgl-rviz-classic/shell/rviz.bash"
```

Bash 函数只影响当前终端中输入的命令。系统文件、`rosrun rviz rviz` 和其他 launch 中的 `pkg="rviz"` 不会被替换。要永久恢复原生程序，删除上面这一行再新开终端。当前终端也可直接执行以下命令。

```bash
unset -f rviz rviz-native
unset _WEBGL_RVIZ_DIR
type rviz
```

## 打开建图数据

初始状态与原生默认配置一致，Fixed Frame 为 `map`，仅显示 Grid。看到 `No TF data` 或 `Unknown frame map` 时检查坐标系和发布节点。启动查看器本身不会生成点云。

1. 在 **Displays → Global Options → Fixed Frame** 的值列输入固定坐标系并回车。FAST-LIO 通常使用 `camera_init`。
2. 点 **Add → By topic**，选中目标话题下的显示类型，再点 **OK**。也可以用 **By display type** 先添加显示项，再编辑 Topic。
3. 查看 FAST-LIO 时，可分别添加 `/cloud_registered` 下的 PointCloud2 和 `/Odometry` 下的 Odometry。用 **Duplicate** 可对同一话题创建不同的显示项。`Decay Time = 0` 只显示最新帧，正值按秒保留历史点云。
4. 在 **Views → Type** 选择 Orbit、XYOrbit、TopDownOrtho、ThirdPersonFollower、FPS 或 FrameAligned。选择 Target Frame 可跟随有 TF 的坐标系。点 Save 保存视角，双击已保存的视角即可恢复。
5. 使用 **File → Open Config** 打开浏览器可访问的 `.rviz` 文件。**Save Config** 和 **Save Config As** 通过浏览器下载文件，不会直接覆盖服务器文件。**Save Image** 导出三维画面。**Panels** 菜单可开关面板。

若已有 FAST-LIO 配置文件，启动时可直接加载。例如已加载 `fast_lio` 工作空间时可执行以下命令。

```bash
rviz -d "$(rospack find fast_lio)/rviz_cfg/loam_livox.rviz"
```

### 点云历史和内存

点云历史按固定坐标系的空间块合并，视野外的块跳过绘制，块内各帧独立过期。右下角显示所有已启用点云图层的有效点总数和已分配的 CPU 顶点缓冲容量（包含预留空间，不含显存及其他开销）。长时间累积可能耗尽内存或显存。卡顿时可减小 **Decay Time**，设为 0 只保留最新帧。切换 Fixed Frame、重置时间或回放时间倒退可能清空历史。

### 如何看帧率

左下方 Time 面板下的状态栏显示实际重绘次数。没有新数据、相机静止且场景没有变化时，帧率可以降到 0。只有数据更新时，绘制上限由 **Global Options → Frame Rate** 决定。拖动和缩放视角时，渲染器会以至少 60 FPS 为目标，实际帧率受显示器、浏览器和场景负载影响。这样即便加载设置为 10 FPS 的 FAST-LIO 配置，视角也可以流畅移动。更高的绘制帧率不会增加 ROS 消息的发布频率。

为降低显卡开销，三维画布使用 1 倍像素比例并关闭多重采样抗锯齿。高分屏上的细线边缘可能更明显。

### 工具栏

- 使用 Interact 或 Move Camera 时，左键旋转，中键或 Shift + 左键平移，右键拖动或滚轮缩放。
- Select 支持框选点云，Panels → Selection 查看选中数据。Focus Camera 点击聚焦，Measure 点击两点测距，Esc 返回 Interact。
- **2D Pose Estimate、2D Nav Goal、Publish Point 会向当前 ROS Master 中的真实话题发送消息。** 前两者按下并拖动指定方向，最后一个点击指定点。默认话题为 `/initialpose`、`/move_base_simple/goal` 和 `/clicked_point`，可在 Panels → Tool Properties 查看和修改。连接机器人时请先核对目标话题与坐标系。
- **3D Pose Estimate** 打开后在当前视角中心的观察焦点显示三轴坐标系，初始 Roll、Pitch、Yaw 均为 0°。在 Translate 模式拖三轴箭头移动，在 Rotate 模式拖旋转环改变朝向。也可在面板直接编辑 XYZ（米）和 Roll、Pitch、Yaw（度）。调整视角时，位姿保持在 Fixed Frame 中。点击 Publish 才会发送 `geometry_msgs/PoseWithCovarianceStamped`，默认话题为 `/initialpose`。Esc 或 Cancel 取消。已有配置可以通过工具栏的 Add Tool 添加此工具。
- Time 中 Pause 暂停显示，Reset 清除显示缓存并重置计时。两者均不停止外部建图或录包回放。

## 在 launch 中启动

ROS 包名为 `webgl_rviz`。将仓库放在 catkin 工作空间的 `src/` 下并加载工作空间，或在当前终端将仓库加入 ROS 搜索路径。

```bash
export ROS_PACKAGE_PATH="$HOME/workspace/webgl-rviz-classic:$ROS_PACKAGE_PATH"
rospack find webgl_rviz
roslaunch webgl_rviz webgl_rviz.launch port:=8766 open_browser:=true
```

在 FAST-LIO 等其他项目的 `<launch>` 内可加入以下片段。请按项目更改配置文件路径，不需要指定文件时删除 `config` 参数。若只想启动网页版，请同时关闭原有 RViz 节点。

```xml
<include file="$(find webgl_rviz)/launch/webgl_rviz.launch">
  <arg name="config" value="$(find fast_lio)/rviz_cfg/loam_livox.rviz" />
  <arg name="port" value="8766" />
  <arg name="open_browser" value="true" />
</include>
```

## 兼容范围与测试

- 支持 Grid、Axes、Group、TF、PointCloud、PointCloud2、LaserScan、Odometry、Pose、PoseArray、PoseWithCovariance、PointStamped、Path、Polygon、GridCells、Map、常用 Marker / MarkerArray 形状，以及 Image 的常用 8 位格式和压缩图像。
- 浏览器不能直接运行原生 Qt / OGRE 插件。RobotModel、InteractiveMarkers、相机投影、外部网格和协方差椭球等尚未实现。部分材质、点样式、时间同步和面板停靠行为与原生有差异。网络传输使用 TCPROS。单帧点云保留所有有效点，历史点云按 Decay Time 清理，不设总点数或帧数上限。Publish Point 仅在命中可选点云时发布该采样点的坐标。
- 可读写常用的 RViz YAML 配置。已有 Qt 窗口布局数据随配置保留，浏览器不重建完整 Qt 二进制窗口状态。网页端的 Recent Configs 缓存在该站点的浏览器本地存储中。
- 在仓库根目录运行 `python3 -m unittest discover -s tests -v` 可离线检查配置、编码、工具消息和 Bash 启动器。若有 Node.js 18 或更高版本，还会自动运行点云历史回归测试，也可单独执行 `node tests/test_cloud.js`。另已用隔离 ROS Master、原生 RViz 和浏览器做配置往返及操作测试。

Three.js r128 的 MIT 许可见 [web/THREE-LICENSE.txt](web/THREE-LICENSE.txt)。本项目为独立的 WebGL 实现，原生图标和字体在运行时从本机安装目录读取。
